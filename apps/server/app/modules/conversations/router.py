"""会话 HTTP 接口（M1-CONV-3 / M1-CONV-4）。

- `POST   /conversations`                        创建会话（单聊幂等去重）
- `GET    /conversations`                         我的会话列表（置顶优先 + 未读数）
- `GET    /conversations/{id}`                    会话详情
- `PATCH  /conversations/{id}`                    标题 / 置顶 / 免打扰
- `GET    /conversations/{id}/members`            成员列表
- `POST   /conversations/{id}/members`            添加成员（owner/admin）
- `DELETE /conversations/{id}/members/{user_id}`  移除成员（owner/admin 或本人退出）
- `PATCH  /conversations/{id}/members/{user_id}`  调整角色（仅群主，admin ↔ member）
- `POST   /conversations/{id}/read`               更新已读游标（M1-MSG-4）
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Path, Response, status

from app.api.deps import CurrentUserDep
from app.modules.conversations.deps import ConversationServiceDep
from app.modules.conversations.schemas import (
    ConversationCreateRequest,
    ConversationListOut,
    ConversationMemberAddRequest,
    ConversationMemberUpdateRequest,
    ConversationOut,
    ConversationUpdateRequest,
    MemberOut,
)

router = APIRouter(prefix="/conversations", tags=["conversations"])

ConversationId = Annotated[uuid.UUID, Path(description="会话 ID")]


@router.post(
    "",
    response_model=ConversationOut,
    status_code=status.HTTP_201_CREATED,
    summary="创建会话（单聊已存在则返回原会话）",
)
async def create_conversation(
    payload: ConversationCreateRequest,
    user: CurrentUserDep,
    service: ConversationServiceDep,
) -> ConversationOut:
    return await service.create(user=user, payload=payload)


@router.get("", response_model=ConversationListOut, summary="我的会话列表")
async def list_conversations(
    user: CurrentUserDep,
    service: ConversationServiceDep,
) -> ConversationListOut:
    return await service.list_for_user(user)


@router.get("/{conversation_id}", response_model=ConversationOut, summary="会话详情")
async def get_conversation(
    conversation_id: ConversationId,
    user: CurrentUserDep,
    service: ConversationServiceDep,
) -> ConversationOut:
    return await service.get_for_user(user=user, conversation_id=conversation_id)


@router.patch("/{conversation_id}", response_model=ConversationOut, summary="会话偏好 / 标题")
async def update_conversation(
    conversation_id: ConversationId,
    payload: ConversationUpdateRequest,
    user: CurrentUserDep,
    service: ConversationServiceDep,
) -> ConversationOut:
    return await service.update(user=user, conversation_id=conversation_id, payload=payload)


@router.get("/{conversation_id}/members", response_model=list[MemberOut], summary="成员列表")
async def list_members(
    conversation_id: ConversationId,
    user: CurrentUserDep,
    service: ConversationServiceDep,
) -> list[MemberOut]:
    return await service.get_members_for_user(user=user, conversation_id=conversation_id)


@router.post(
    "/{conversation_id}/members",
    response_model=ConversationOut,
    summary="添加成员（owner/admin）",
)
async def add_members(
    conversation_id: ConversationId,
    payload: ConversationMemberAddRequest,
    user: CurrentUserDep,
    service: ConversationServiceDep,
) -> ConversationOut:
    return await service.add_members(
        user=user, conversation_id=conversation_id, member_ids=payload.member_ids
    )


@router.delete(
    "/{conversation_id}/members/{member_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="移除成员（owner/admin 踢人，或本人退出）",
)
async def remove_member(
    conversation_id: ConversationId,
    member_id: Annotated[uuid.UUID, Path(description="被移除的用户 ID")],
    user: CurrentUserDep,
    service: ConversationServiceDep,
) -> Response:
    await service.remove_member(user=user, conversation_id=conversation_id, member_id=member_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch(
    "/{conversation_id}/members/{member_id}",
    response_model=MemberOut,
    summary="调整成员角色（仅群主，admin ↔ member）",
)
async def update_member_role(
    conversation_id: ConversationId,
    member_id: Annotated[uuid.UUID, Path(description="目标成员的用户 ID")],
    payload: ConversationMemberUpdateRequest,
    user: CurrentUserDep,
    service: ConversationServiceDep,
) -> MemberOut:
    return await service.update_member_role(
        user=user,
        conversation_id=conversation_id,
        member_id=member_id,
        role=payload.role,
    )
