"""AI 对话 HTTP/SSE 接口。"""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Header, Path, Query, Response, status
from fastapi.responses import StreamingResponse

from app.api.deps import CurrentUserDep, SettingsDep
from app.core.errors import AppError, ErrorCode
from app.modules.ai.deps import AIChatServiceDep, AIRunServiceDep
from app.modules.ai.schemas import (
    AIChatOut,
    AIChatRequest,
    AIConfigOut,
    AIRunCreateRequest,
    AIRunFinalizeRequest,
    AIRunListOut,
    AIRunOut,
)

router = APIRouter(prefix="/ai", tags=["ai"])
run_router = APIRouter(tags=["ai"])

AIApiKeyHeader = Annotated[
    str | None,
    Header(
        alias="X-AI-API-Key",
        description="本次请求使用的 AI API Key；不会写入日志",
        max_length=512,
    ),
]

ConversationId = Annotated[uuid.UUID, Path(description="会话 ID")]
RunId = Annotated[uuid.UUID, Path(description="AI 运行 ID")]


def _sse(payload: dict[str, object]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


async def _event_stream(chunks: AsyncIterator[str]) -> AsyncIterator[str]:
    try:
        async for chunk in chunks:
            yield _sse({"type": "delta", "content": chunk})
        yield _sse({"type": "done"})
        yield "data: [DONE]\n\n"
    except AppError as exc:
        yield _sse({"type": "error", "code": exc.code, "message": exc.message})
    except Exception:
        yield _sse(
            {
                "type": "error",
                "code": ErrorCode.PROVIDER_ERROR,
                "message": "AI 流式响应中断，请重试",
            }
        )


@router.get("/config", response_model=AIConfigOut, summary="获取 AI Provider 配置")
async def get_ai_config(
    _: CurrentUserDep,
    settings: SettingsDep,
) -> AIConfigOut:
    return AIConfigOut(
        base_url=settings.ai_api_base_url,
        default_model=settings.ai_default_model,
    )


@router.post(
    "/chat",
    response_model=AIChatOut,
    summary="OpenAI-compatible AI 对话（普通 / SSE 流式）",
    responses={
        200: {
            "description": "非流式返回 JSON；stream=true 时返回 text/event-stream",
            "content": {
                "application/json": {},
                "text/event-stream": {
                    "schema": {"type": "string"},
                    "example": 'data: {"type":"delta","content":"你好"}\\n\\n',
                },
            },
        }
    },
)
async def chat(
    payload: AIChatRequest,
    _: CurrentUserDep,
    service: AIChatServiceDep,
    api_key: AIApiKeyHeader = None,
) -> AIChatOut | Response:
    if not payload.stream:
        return await service.complete(payload, api_key)
    chunks = await service.open_stream(payload, api_key)
    return StreamingResponse(
        _event_stream(chunks),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@run_router.post(
    "/conversations/{conversation_id}/ai-runs",
    response_model=AIRunOut,
    status_code=status.HTTP_202_ACCEPTED,
    summary="创建会话内 AI Run（异步队列执行）",
)
async def start_ai_run(
    conversation_id: ConversationId,
    payload: AIRunCreateRequest,
    user: CurrentUserDep,
    service: AIRunServiceDep,
    api_key: AIApiKeyHeader = None,
) -> AIRunOut:
    return await service.start(
        user=user,
        conversation_id=conversation_id,
        payload=payload,
        api_key=api_key,
    )


@run_router.get(
    "/conversations/{conversation_id}/ai-runs",
    response_model=AIRunListOut,
    summary="会话内 AI Run 列表",
)
async def list_ai_runs(
    conversation_id: ConversationId,
    user: CurrentUserDep,
    service: AIRunServiceDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> AIRunListOut:
    return await service.list_for_conversation(
        user=user, conversation_id=conversation_id, limit=limit
    )


@router.get("/runs/{run_id}", response_model=AIRunOut, summary="查询 AI Run")
async def get_ai_run(
    run_id: RunId,
    user: CurrentUserDep,
    service: AIRunServiceDep,
) -> AIRunOut:
    return await service.get_for_user(user=user, run_id=run_id)


@router.post("/runs/{run_id}/cancel", response_model=AIRunOut, summary="取消 AI Run")
async def cancel_ai_run(
    run_id: RunId,
    user: CurrentUserDep,
    service: AIRunServiceDep,
) -> AIRunOut:
    return await service.cancel(user=user, run_id=run_id)


@router.post("/runs/{run_id}/retry", response_model=AIRunOut, summary="重试失败 AI Run")
async def retry_ai_run(
    run_id: RunId,
    user: CurrentUserDep,
    service: AIRunServiceDep,
    api_key: AIApiKeyHeader = None,
) -> AIRunOut:
    return await service.retry(user=user, run_id=run_id, api_key=api_key)


@router.post(
    "/runs/{run_id}/finalize",
    response_model=AIRunOut,
    summary="提交客户端加密后的 AI 正文并定稿",
)
async def finalize_ai_run(
    run_id: RunId,
    payload: AIRunFinalizeRequest,
    user: CurrentUserDep,
    service: AIRunServiceDep,
) -> AIRunOut:
    return await service.finalize(user=user, run_id=run_id, payload=payload)


__all__ = ["router", "run_router"]
