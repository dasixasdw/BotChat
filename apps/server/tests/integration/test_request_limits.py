"""M3-OPS-5：请求体上限与限流标识加固。"""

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
async def guarded_app(test_settings: Settings) -> Any:
    settings = test_settings.model_copy(
        update={
            "rate_limit_enabled": True,
            "rate_limit_requests": 2,
            "rate_limit_auth_requests": 2,
            "http_max_body_bytes": 128,
            "files_max_bytes": 32 * 1024 * 1024,
        }
    )
    application = create_app(settings)
    async with application.router.lifespan_context(application):
        engine = get_engine()
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        yield application


@pytest_asyncio.fixture
async def guarded_client(guarded_app: Any) -> Any:
    transport = ASGITransport(app=guarded_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


@pytest.mark.integration
async def test_oversize_body_is_rejected_before_handling(
    guarded_client: AsyncClient,
) -> None:
    response = await guarded_client.post(
        f"{API}/auth/register",
        content=b"x" * 4096,
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413, response.text
    body = response.json()
    assert body["code"] == "PAYLOAD_TOO_LARGE"
    assert body["detail"]["limit_bytes"] == 128


@pytest.mark.integration
async def test_file_upload_uses_files_limit_not_http_limit(
    guarded_client: AsyncClient,
) -> None:
    # 文件接口的额度是 files_max_bytes（32 MiB），不会被 128 字节的通用上限误伤
    response = await guarded_client.post(
        f"{API}/files?filename=a.bin&sha256={'0' * 64}",
        content=b"x" * 4096,
        headers={"Content-Type": "application/octet-stream"},
    )
    assert response.status_code in {401, 403, 422}, "应到达业务层（未登录），而不是 413"


@pytest.mark.integration
async def test_rotating_authorization_header_cannot_bypass_limit(
    guarded_client: AsyncClient,
) -> None:
    for index in range(2):
        response = await guarded_client.get(
            f"{API}/not-a-real-endpoint",
            headers={"Authorization": f"Bearer fake-token-{index}"},
        )
        assert response.status_code == 404

    blocked = await guarded_client.get(
        f"{API}/not-a-real-endpoint",
        headers={"Authorization": "Bearer another-fake-token"},
    )
    assert blocked.status_code == 429, "换 token 不能绕过限流（按 IP 计数）"
