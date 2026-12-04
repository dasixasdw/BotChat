"""在线状态查询接口（M2-PRES-3）。

- `GET /users/{user_id}/presence`：自己或与自己有共同会话的用户可查；
- `GET /conversations/{conversation_id}/presence`：会话成员可查成员在线状态。
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Path

from app.api.deps import CurrentUserDep, SessionDep
from app.core.errors import ForbiddenError
from app.modules.conversations import ConversationService
from app.modules.presence.deps import PresenceServiceDep
from app.modules.presence.schemas import PresenceListOut, PresenceOut

router = APIRouter(tags=["presence"])

UserId = Annotated[uuid.UUID, Path(description="目标用户 ID")]
ConversationId = Annotated[uuid.UUID, Path(description="会话 ID")]


@router.get(
    "/users/{user_id}/presence",
    response_model=PresenceOut,
    summary="查询用户在线状态（自己或有共同会话的用户）",
)
async def get_user_presence(
    user_id: UserId,
    user: CurrentUserDep,
    session: SessionDep,
    service: PresenceServiceDep,
) -> PresenceOut:
    if user_id != user.id:
        shared = await ConversationService(session).has_shared_conversation(user.id, user_id)
        if not shared:
            raise ForbiddenError("只能查询自己或有共同会话的用户的在线状态")
    record = await service.get(user_id)
    return PresenceOut.model_validate(record)


@router.get(
    "/conversations/{conversation_id}/presence",
    response_model=PresenceListOut,
    summary="查询会话成员的在线状态",
)
async def get_conversation_presence(
    conversation_id: ConversationId,
    user: CurrentUserDep,
    session: SessionDep,
    service: PresenceServiceDep,
) -> PresenceListOut:
    conversations = ConversationService(session)
    await conversations.require_member(
        user=user, conversation_id=conversation_id, action="conversation.read"
    )
    member_ids = await conversations.get_user_member_ids(conversation_id)
    records = await service.get_many(member_ids)
    return PresenceListOut(
        items=[
            PresenceOut.model_validate(records[member_id])
            for member_id in member_ids
            if member_id in records
        ]
    )


__all__ = ["router"]
