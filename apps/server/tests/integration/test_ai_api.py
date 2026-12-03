"""AI 对话 HTTP / SSE 接口集成测试（Mock Provider，不访问真实上游）。"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import pytest
from httpx import AsyncClient

from app.modules.ai.deps import get_ai_chat_service
from app.modules.ai.schemas import AIChatOut, AIChatRequest, AIUsageOut

API = "/api/v1"


class FakeAIService:
    def __init__(self) -> None:
        self.last_key: str | None = None
        self.last_request: AIChatRequest | None = None

    async def complete(self, request: AIChatRequest, api_key: str | None) -> AIChatOut:
        self.last_request = request
        self.last_key = api_key
        return AIChatOut(
            id="chat-test",
            model=request.model or "default-model",
            content="测试回复",
            finish_reason="stop",
            usage=AIUsageOut(prompt_tokens=1, completion_tokens=2, total_tokens=3),
        )

    async def open_stream(
        self,
        request: AIChatRequest,
        api_key: str | None,
    ) -> AsyncIterator[str]:
        self.last_request = request
        self.last_key = api_key

        async def chunks() -> AsyncIterator[str]:
            yield "流式"
            yield "回复"

        return chunks()


@pytest.mark.integration
async def test_ai_chat_requires_login(client: AsyncClient) -> None:
    response = await client.post(
        f"{API}/ai/chat",
        json={"messages": [{"role": "user", "content": "hi"}]},
    )
    assert response.status_code == 401


@pytest.mark.integration
async def test_ai_config_and_chat_accept_key_header(
    app: Any,
    client: AsyncClient,
    registered_user: dict[str, Any],
) -> None:
    fake = FakeAIService()
    app.dependency_overrides[get_ai_chat_service] = lambda: fake
    try:
        config = await client.get(f"{API}/ai/config", headers=registered_user["headers"])
        assert config.status_code == 200
        assert config.json()["default_model"] == "gpt-4o-mini"

        response = await client.post(
            f"{API}/ai/chat",
            headers={**registered_user["headers"], "X-AI-API-Key": "sk-client"},
            json={
                "messages": [{"role": "user", "content": "你好"}],
                "model": "demo-model",
                "stream": False,
            },
        )
    finally:
        app.dependency_overrides.pop(get_ai_chat_service, None)

    assert response.status_code == 200, response.text
    assert response.json()["content"] == "测试回复"
    assert fake.last_key == "sk-client"
    assert fake.last_request is not None
    assert fake.last_request.model == "demo-model"


@pytest.mark.integration
async def test_ai_stream_returns_sse_events(
    app: Any,
    client: AsyncClient,
    registered_user: dict[str, Any],
) -> None:
    fake = FakeAIService()
    app.dependency_overrides[get_ai_chat_service] = lambda: fake
    try:
        response = await client.post(
            f"{API}/ai/chat",
            headers={**registered_user["headers"], "X-AI-API-Key": "sk-client"},
            json={
                "messages": [{"role": "user", "content": "你好"}],
                "stream": True,
            },
        )
    finally:
        app.dependency_overrides.pop(get_ai_chat_service, None)

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert '"content": "流式"' in response.text
    assert '"content": "回复"' in response.text
    assert '"type": "done"' in response.text
    assert "data: [DONE]" in response.text
