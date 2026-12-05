"""M2-AI / M2-RUN 集成测试。

覆盖异步队列、上下文、流式事件、取消、自动重试、e2e 定稿和运行查询。
"""

from __future__ import annotations

import asyncio
import tempfile
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from tests.integration.test_realtime_ws import WSClient

from app.core.config import Settings
from app.core.db import get_engine, get_sessionmaker
from app.core.errors import AppError, ErrorCode
from app.main import create_app
from app.models import Base
from app.modules.ai.models import AIRun
from app.modules.ai.provider import ProviderChunk
from app.modules.ai.repository import AIRunRepository
from app.modules.ai.schemas import AIChatOut, AIChatRequest
from app.modules.ai.worker import AIRunWorker

API = "/api/v1"


@pytest_asyncio.fixture
async def app() -> AsyncIterator[Any]:
    """AI 后台 Worker 需要真实文件数据库，避免 SQLite 内存库共享连接串场."""
    db_path = Path(tempfile.gettempdir()) / f"robochat-ai-runs-{uuid.uuid4().hex}.db"
    storage_root = Path(tempfile.gettempdir()) / f"robochat-ai-files-{uuid.uuid4().hex}"
    storage_root.mkdir()
    settings = Settings(
        _env_file=None,
        environment="test",
        log_json=False,
        database_url=f"sqlite+aiosqlite:///{db_path.as_posix()}",
        redis_url=None,
        jwt_secret="test-secret-0123456789-0123456789-abcdef",
        rate_limit_enabled=False,
        ai_worker_enabled=False,
        ai_worker_poll_seconds=0.01,
        files_storage_root=str(storage_root),
    )
    application = create_app(settings)
    try:
        async with application.router.lifespan_context(application):
            engine = get_engine()
            async with engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
            yield application
    finally:
        db_path.unlink(missing_ok=True)
        import shutil

        shutil.rmtree(storage_root, ignore_errors=True)


@pytest_asyncio.fixture
async def client(app: Any) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _envelope(recipient_ids: list[str], marker: str = "ai") -> dict[str, Any]:
    return {
        "v": 1,
        "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
        "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": f"Y3Q-{marker}"},
        "keys": {
            recipient: {"epk": "ZXBr", "iv": "aXY=", "ct": f"d3JhcHBlZC0{marker}"}
            for recipient in recipient_ids
        },
    }


async def _register(client: AsyncClient, username: str) -> dict[str, Any]:
    username = f"{username}{uuid.uuid4().hex[:6]}"
    response = await client.post(
        f"{API}/auth/register", json={"username": username, "password": "password123"}
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    payload["headers"] = {"Authorization": f"Bearer {payload['tokens']['access_token']}"}
    return payload


async def _conversation(client: AsyncClient, alice: dict[str, Any], bob: dict[str, Any]) -> str:
    response = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


class FakeProvider:
    name = "openai-compatible"

    def __init__(
        self,
        chunks: list[str] | None = None,
        *,
        errors: list[AppError | None] | None = None,
        endless: bool = False,
    ) -> None:
        self.chunks = chunks or ["测试", "回复"]
        self.errors = errors or [None]
        self.endless = endless
        self.calls = 0
        self.last_request: AIChatRequest | None = None

    async def complete(self, request: AIChatRequest, api_key: str | None) -> AIChatOut:
        self.last_request = request
        return AIChatOut(model=request.model or "fake", content="".join(self.chunks))

    async def stream(
        self, request: AIChatRequest, api_key: str | None
    ) -> AsyncIterator[ProviderChunk]:
        self.last_request = request
        call = self.calls
        self.calls += 1
        error = self.errors[call] if call < len(self.errors) else None
        if error is not None:
            raise error
        if self.endless:
            while True:
                yield ProviderChunk(content="部分")
                await asyncio.sleep(0.02)
        for chunk in self.chunks:
            yield ProviderChunk(content=chunk)

    async def stream_texts(self, request: AIChatRequest, api_key: str | None) -> AsyncIterator[str]:
        async for chunk in self.stream(request, api_key):
            if chunk.content:
                yield chunk.content


class FakeRegistry:
    def __init__(self, provider: FakeProvider) -> None:
        self.provider = provider

    def build(self, _name: str) -> FakeProvider:
        return self.provider

    def candidates(self, _primary: str | None = None) -> list[FakeProvider]:
        return [self.provider]


def _make_worker(app: Any, provider: FakeProvider) -> AIRunWorker:
    return AIRunWorker(
        app.state.settings,
        app.state.task_queue,
        providers=FakeRegistry(provider),  # type: ignore[arg-type]
        session_factory=get_sessionmaker(),
    )


async def _claim_next() -> uuid.UUID:
    async with get_sessionmaker()() as session:
        run = await AIRunRepository(session).claim_next()
        assert run is not None
        return run.id


async def _wait_for_status(
    client: AsyncClient,
    headers: dict[str, str],
    run_id: str,
    expected: str,
    *,
    timeout_seconds: float = 5.0,
) -> dict[str, Any]:
    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout_seconds
    last: dict[str, Any] | None = None
    while loop.time() < deadline:
        response = await client.get(f"{API}/ai/runs/{run_id}", headers=headers)
        assert response.status_code == 200, response.text
        last = response.json()
        if last["status"] == expected:
            return last
        await asyncio.sleep(0.02)
    raise AssertionError(f"run {run_id} 未进入状态 {expected}，最后状态：{last}")


@pytest.mark.integration
async def test_stream_run_and_finalize_creates_encrypted_message(
    app: Any,
    client: AsyncClient,
) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _conversation(client, alice, bob)
    provider = FakeProvider(["你", "好"])
    worker = _make_worker(app, provider)
    async with WSClient(app, bob["tokens"]["access_token"]) as bob_ws:
        response = await client.post(
            f"{API}/conversations/{conversation_id}/ai-runs",
            headers={**alice["headers"], "X-AI-API-Key": "sk-test"},
            json={
                "system_prompt": "简短回答",
                "model": "demo-model",
                "messages": [
                    {"role": "user", "content": "历史"},
                    {"role": "assistant", "content": "历史回复"},
                    {"role": "user", "content": "你好"},
                ],
            },
        )
        assert response.status_code == 202, response.text
        run_id = str(await _claim_next())
        await worker.process(uuid.UUID(run_id))
        assert response.json()["id"] == run_id

        deltas = await bob_ws.wait_count("message.delta", 2)
        assert [item["data"]["chunk"] for item in deltas] == ["你", "好"]
        assert [item["data"]["index"] for item in deltas] == [0, 1]
        required = await bob_ws.wait_for("ai.finalize_required")
        assert required["data"]["content"] == "你好"

        run = await _wait_for_status(client, alice["headers"], run_id, "awaiting_finalize")
        assert run["context_messages"] == 4
        assert run["first_token_ms"] is not None

    finalized = await client.post(
        f"{API}/ai/runs/{run_id}/finalize",
        headers=alice["headers"],
        json={
            "client_msg_id": f"ai-{uuid.uuid4().hex[:12]}",
            "content": _envelope([alice["user"]["id"], bob["user"]["id"]]),
        },
    )
    assert finalized.status_code == 200, finalized.text
    assert finalized.json()["status"] == "completed"
    assert finalized.json()["message_id"] is not None

    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=alice["headers"]
    )
    message = page.json()["items"][0]
    assert message["seq"] == 1
    assert message["sender_type"] == "system"
    assert message["status"] == "active"

    async with get_sessionmaker()() as session:
        stored = (
            await session.execute(select(AIRun).where(AIRun.id == uuid.UUID(run_id)))
        ).scalar_one()
        assert stored.input_ciphertext is None
        assert stored.api_key_ciphertext is None

    usage = await client.get(f"{API}/usage/summary", headers=alice["headers"])
    assert usage.status_code == 200
    assert usage.json()["used_tokens"] > 0


@pytest.mark.integration
async def test_cancel_preserves_partial_through_finalize(
    app: Any,
    client: AsyncClient,
) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _conversation(client, alice, bob)
    provider = FakeProvider(endless=True)
    worker = _make_worker(app, provider)
    started = await client.post(
        f"{API}/conversations/{conversation_id}/ai-runs",
        headers={**alice["headers"], "X-AI-API-Key": "sk-test"},
        json={"messages": [{"role": "user", "content": "写长一点"}]},
    )
    run_id = str(await _claim_next())
    assert started.json()["id"] == run_id
    async with WSClient(app, bob["tokens"]["access_token"]) as bob_ws:
        task = asyncio.create_task(worker.process(uuid.UUID(run_id)))
        await bob_ws.wait_for("message.delta")

        cancelled = await client.post(f"{API}/ai/runs/{run_id}/cancel", headers=alice["headers"])
        assert cancelled.status_code == 200
        await asyncio.wait_for(task, timeout=3)
        await bob_ws.wait_for("message.failed")
        run = await _wait_for_status(client, alice["headers"], run_id, "cancelled")
        assert run["error_code"] == ErrorCode.CANCELLED

    finalized = await client.post(
        f"{API}/ai/runs/{run_id}/finalize",
        headers=alice["headers"],
        json={
            "client_msg_id": f"ai-{uuid.uuid4().hex[:12]}",
            "content": _envelope([alice["user"]["id"], bob["user"]["id"]]),
        },
    )
    assert finalized.status_code == 200, finalized.text
    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=alice["headers"]
    )
    assert page.json()["items"], page.text
    assert page.json()["items"][0]["status"] == "interrupted"


@pytest.mark.integration
async def test_failed_run_retries_automatically(
    app: Any,
    client: AsyncClient,
) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _conversation(client, alice, bob)
    retryable = AppError(
        ErrorCode.PROVIDER_ERROR,
        "临时上游错误",
        status_code=502,
        retryable=True,
    )
    provider = FakeProvider(["重试成功"], errors=[retryable, None])
    worker = _make_worker(app, provider)
    response = await client.post(
        f"{API}/conversations/{conversation_id}/ai-runs",
        headers={**alice["headers"], "X-AI-API-Key": "sk-test"},
        json={"messages": [{"role": "user", "content": "hi"}]},
    )
    run_id = str(await _claim_next())
    assert response.json()["id"] == run_id
    await worker.process(uuid.UUID(run_id))
    run = await _wait_for_status(client, alice["headers"], run_id, "awaiting_finalize")
    assert run["attempt"] == 2
    assert provider.calls == 2
