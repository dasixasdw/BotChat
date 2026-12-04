"""M2-AI-7：AI Run 创建前的配额预检（已用完直接 413）。"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.core.db import Base, get_engine, get_sessionmaker
from app.main import create_app
from app.modules.usage.models import UsageRecord

API = "/api/v1"


def _envelope(recipients: list[str]) -> dict[str, Any]:
    return {
        "v": 1,
        "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
        "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": "Y3Q"},
        "keys": {rid: {"epk": "ZXBr", "iv": "aXY=", "ct": "dw=="} for rid in recipients},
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
async def quota_app(test_settings: Settings) -> Any:
    settings = test_settings.model_copy(
        update={"usage_monthly_token_quota": 10, "rate_limit_enabled": False}
    )
    application = create_app(settings)
    async with application.router.lifespan_context(application):
        engine = get_engine()
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        yield application


@pytest_asyncio.fixture
async def quota_client(quota_app: Any) -> Any:
    transport = ASGITransport(app=quota_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


@pytest.mark.integration
async def test_ai_run_rejected_when_quota_exhausted(
    quota_app: Any, quota_client: AsyncClient
) -> None:
    alice = await _register(quota_client, "alice")
    bob = await _register(quota_client, "bob")
    conversation = await quota_client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    conversation_id = conversation.json()["id"]

    # 直接把本月用量打到配额上限
    async with get_sessionmaker()() as session:
        session.add(
            UsageRecord(
                user_id=uuid.UUID(alice["user"]["id"]),
                provider="test",
                model="test",
                prompt_tokens=10,
                completion_tokens=0,
                total_tokens=10,
            )
        )
        await session.commit()

    response = await quota_client.post(
        f"{API}/conversations/{conversation_id}/ai-runs",
        headers={**alice["headers"], "X-AI-API-Key": "sk-test"},
        json={"messages": [{"role": "user", "content": "你好"}]},
    )
    assert response.status_code == 413, response.text
    assert response.json()["code"] == "QUOTA_EXCEEDED"
