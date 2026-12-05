"""群聊域事件（M3-GROUP-2）。

事件类型（供 realtime / sync / notifications 订阅）：

- ``conversation.member.joined``  成员被邀请入群
- ``conversation.member.left``    成员主动退群
- ``conversation.member.removed`` 成员被移出
- ``conversation.member.role_changed`` 成员角色变更（admin ↔ member）
- ``conversation.updated``        群名 / 头像 / 公告变更

payload 只含标识与元数据，不含消息内容；消息正文仍走 message.* 事件。
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from pydantic import BaseModel, Field

EVENT_CONVERSATION_UPDATED = "conversation.updated"
EVENT_MEMBER_JOINED = "conversation.member.joined"
EVENT_MEMBER_LEFT = "conversation.member.left"
EVENT_MEMBER_REMOVED = "conversation.member.removed"
EVENT_MEMBER_ROLE_CHANGED = "conversation.member.role_changed"


def _now() -> datetime:
    return datetime.now(UTC)


class ConversationUpdatedPayload(BaseModel):
    """群资料变更（只带本次实际改动的字段）。"""

    conversation_id: uuid.UUID
    actor_id: uuid.UUID
    title: str | None = None
    avatar_url: str | None = None
    announcement: str | None = None
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)
    occurred_at: datetime = Field(default_factory=_now)


class MemberJoinedPayload(BaseModel):
    conversation_id: uuid.UUID
    actor_id: uuid.UUID
    member_ids: list[uuid.UUID]
    role: str = "member"
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)
    occurred_at: datetime = Field(default_factory=_now)


class MemberLeftPayload(BaseModel):
    """本人主动退群。"""

    conversation_id: uuid.UUID
    member_id: uuid.UUID
    actor_id: uuid.UUID
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)
    occurred_at: datetime = Field(default_factory=_now)


class MemberRemovedPayload(BaseModel):
    """被群主/管理员移出。"""

    conversation_id: uuid.UUID
    member_id: uuid.UUID
    actor_id: uuid.UUID
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)
    occurred_at: datetime = Field(default_factory=_now)


class MemberRoleChangedPayload(BaseModel):
    conversation_id: uuid.UUID
    member_id: uuid.UUID
    actor_id: uuid.UUID
    role: str
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)
    occurred_at: datetime = Field(default_factory=_now)


__all__ = [
    "EVENT_CONVERSATION_UPDATED",
    "EVENT_MEMBER_JOINED",
    "EVENT_MEMBER_LEFT",
    "EVENT_MEMBER_REMOVED",
    "EVENT_MEMBER_ROLE_CHANGED",
    "ConversationUpdatedPayload",
    "MemberJoinedPayload",
    "MemberLeftPayload",
    "MemberRemovedPayload",
    "MemberRoleChangedPayload",
]
