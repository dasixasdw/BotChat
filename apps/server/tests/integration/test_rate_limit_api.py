"""限流中间件集成测试（M3-OPS-1）。

覆盖：常规接口超限 429（含 Retry-After / X-RateLimit-*）、健康检查豁免、
认证接口更严格阈值、token 维度隔离。
"""

from __future__ import annotations

from typing import Any

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.core.db import Base, get_engine
from app.main import create_app

API = "/api/v1"


@pytest_asyncio.fixture
async def limited_app(test_settings: Settings) -> Any:
    settings = test_settings.model_copy(
        update={
            "rate_limit_enabled": True,
            "rate_limit_window_seconds": 60,
            "rate_limit_requests": 3,
            "rate_limit_auth_requests": 2,
        }
    )
    application = create_app(settings)
    async with application.router.lifespan_context(application):
        engine = get_engine()
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        yield application


@pytest_asyncio.fixture
async def limited_client(limited_app: Any) -> Any:
    transport = ASGITransport(app=limited_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


@pytest.mark.integration
async def test_general_limit_returns_429(limited_client: AsyncClient) -> None:
    for _ in range(3):
        probe = await limited_client.get(f"{API}/not-a-real-endpoint")
        assert probe.status_code == 404

    blocked = await limited_client.get(f"{API}/not-a-real-endpoint")
    assert blocked.status_code == 429, blocked.text
    body = blocked.json()
    assert body["code"] == "RATE_LIMITED"
    assert body["retryable"] is True
    assert body["retry_after_ms"] > 0
    assert int(blocked.headers["Retry-After"]) >= 1
    assert blocked.headers["X-RateLimit-Remaining"] == "0"
    assert blocked.headers["X-RateLimit-Limit"] == "3"


@pytest.mark.integration
async def test_health_endpoints_are_exempt(limited_client: AsyncClient) -> None:
    for _ in range(10):
        response = await limited_client.get("/healthz")
        assert response.status_code == 200
    # 健康检查不消耗业务额度：常规接口仍能用满 3 次
    for _ in range(3):
        assert (await limited_client.get(f"{API}/not-a-real-endpoint")).status_code == 404
    assert (await limited_client.get(f"{API}/not-a-real-endpoint")).status_code == 429


@pytest.mark.integration
async def test_auth_endpoints_have_stricter_limit(limited_client: AsyncClient) -> None:
    payload = {"username": "nobody", "password": "password123"}
    for _ in range(2):
        response = await limited_client.post(f"{API}/auth/login", json=payload)
        assert response.status_code == 401

    blocked = await limited_client.post(f"{API}/auth/login", json=payload)
    assert blocked.status_code == 429, blocked.text
    assert blocked.json()["detail"]["policy"] == "auth"


@pytest.mark.integration
async def test_token_keys_are_isolated(limited_client: AsyncClient) -> None:
    headers_a = {"Authorization": "Bearer token-a"}
    headers_b = {"Authorization": "Bearer token-b"}

    for _ in range(3):
        assert (
            await limited_client.get(f"{API}/not-a-real-endpoint", headers=headers_a)
        ).status_code == 404
    assert (
        await limited_client.get(f"{API}/not-a-real-endpoint", headers=headers_a)
    ).status_code == 429
    # 另一个 token 有自己的额度
    assert (
        await limited_client.get(f"{API}/not-a-real-endpoint", headers=headers_b)
    ).status_code == 404


@pytest.mark.integration
async def test_successful_response_carries_remaining(limited_client: AsyncClient) -> None:
    response = await limited_client.get(f"{API}/not-a-real-endpoint")
    assert response.status_code == 404
    assert response.headers["X-RateLimit-Remaining"] == "2"
    assert response.headers["X-RateLimit-Limit"] == "3"
