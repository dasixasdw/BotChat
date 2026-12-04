"""M3-OPS-5：WS 连接上限与入站事件频率限制。"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from tests.integration.test_realtime_ws import WSClient

from app.core.config import Settings
from app.core.db import Base, get_engine
from app.main import create_app
from app.modules.realtime import get_connection_manager
from app.modules.realtime.gateway import handle_connection

API = "/api/v1"


def _frame(event_type: str, data: dict[str, Any]) -> dict[str, Any]:
    return {
        "v": 1,
        "id": f"{event_type}-{uuid.uuid4().hex[:8]}",
        "type": event_type,
        "ts": 1767225600000,
        "data": data,
    }


async def _register(client: AsyncClient, name: str) -> dict[str, Any]:
    username = f"{name}{uuid.uuid4().hex[:6]}"
    response = await client.post(
        f"{API}/auth/register", json={"username": username, "password": "password123"}
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    payload["headers"] = {"Authorization": f"Bearer {payload['tokens']['access_token']}"}
    return payload


@pytest_asyncio.fixture
async def limited_app(test_settings: Settings) -> Any:
    settings = test_settings.model_copy(
        update={
            "ws_max_connections_per_user": 1,
            "ws_max_events_per_second": 3,
            "rate_limit_enabled": False,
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
async def test_second_connection_over_limit_is_closed(
    limited_app: Any, limited_client: AsyncClient
) -> None:
    user = await _register(limited_client, "alice")
    token = user["tokens"]["access_token"]

    async with WSClient(limited_app, token):
        # 第二个连接：manager.register 返回 False → 网关发错误并关闭
        second = WSClient(limited_app, token)
        second.ws.feed(_frame("auth", {"token": token}))
        task = asyncio.create_task(handle_connection(second.ws, limited_app.state.settings))
        for _ in range(50):
            if second.ws.closed is not None:
                break
            await asyncio.sleep(0.02)
        assert second.ws.closed is not None, "超过单用户连接上限应被关闭"
        await task

    assert get_connection_manager().connection_count == 0


@pytest.mark.integration
async def test_event_rate_limit_returns_error(
    limited_app: Any, limited_client: AsyncClient
) -> None:
    user = await _register(limited_client, "bob")
    async with WSClient(limited_app, user["tokens"]["access_token"]) as ws:
        # 认证本身消耗 1 次额度；连发 5 个 ping，必然有被拒绝的
        for index in range(5):
            ws.send(_frame("ping", {"nonce": f"n{index}"}))
        error = await ws.wait_for("error", limit_s=3.0)
        assert error["data"]["code"] == "RATE_LIMITED"
        assert error["data"]["retryable"] is True
