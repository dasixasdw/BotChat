"""消息 HTTP 接口（M1-MSG-3 / M1-MSG-4 / 撤回）。

- `POST /conversations/{id}/messages`  发送（幂等，正文为密文信封）
- `GET  /conversations/{id}/messages`  历史分页 / 离线补拉（before_seq / after_seq）
- `POST /messages/{id}/recall`         撤回（清空密文正文）
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Path, Query, status

from app.api.deps import CurrentUserDep
from app.modules.messages.deps import MessageServiceDep
from app.modules.messages.schemas import (
    MessageOut,
    MessagePageOut,
    MessageSendRequest,
)

router = APIRouter(tags=["messages"])

ConversationId = Annotated[uuid.UUID, Path(description="会话 ID")]
MessageId = Annotated[uuid.UUID, Path(description="消息 ID")]


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=MessageOut,
    status_code=status.HTTP_201_CREATED,
    summary="发送消息（正文为端到端加密信封）",
)
async def send_message(
    conversation_id: ConversationId,
    payload: MessageSendRequest,
    user: CurrentUserDep,
    service: MessageServiceDep,
) -> MessageOut:
    return await service.send(user=user, conversation_id=conversation_id, payload=payload)


@router.get(
    "/conversations/{conversation_id}/messages",
    response_model=MessagePageOut,
    summary="历史分页 / 离线补拉",
)
async def list_messages(
    conversation_id: ConversationId,
    user: CurrentUserDep,
    service: MessageServiceDep,
    before_seq: Annotated[int | None, Query(ge=0, description="取更早的消息（不含）")] = None,
    after_seq: Annotated[int | None, Query(ge=0, description="取更新的消息（离线补拉）")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> MessagePageOut:
    return await service.list_page(
        user=user,
        conversation_id=conversation_id,
        before_seq=before_seq,
        after_seq=after_seq,
        limit=limit,
    )


@router.post(
    "/messages/{message_id}/recall",
    response_model=MessageOut,
    summary="撤回消息（清空密文正文，仅发送者在时限内可撤回）",
)
async def recall_message(
    message_id: MessageId,
    user: CurrentUserDep,
    service: MessageServiceDep,
) -> MessageOut:
    return await service.recall(user=user, message_id=message_id)
