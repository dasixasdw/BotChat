"""会话域对外数据结构（参与 OpenAPI 契约导出）。

设计取舍：会话列表**不内联消息正文**。正文是端到端加密信封且体积不可控，
列表只给 `last_seq` / `last_message_at` / `unread`，消息由
`GET /conversations/{id}/messages` 分页拉取。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

ConversationType = Literal["direct", "group", "bot"]


class ConversationCreateRequest(BaseModel):
    """创建会话。

    - `direct`：`member_ids` 为对方用户 ID，长度必须为 1；已存在则复用（幂等）。
    - `group`：`member_ids` 为其余成员，`title` 必填。
    """

    type: ConversationType = "direct"
    member_ids: list[uuid.UUID] = Field(
        min_length=1, max_length=64, description="其他成员的用户 ID（不含自己）"
    )
    title: str | None = Field(default=None, max_length=128)

    @model_validator(mode="after")
    def _check_shape(self) -> ConversationCreateRequest:
        if len(set(self.member_ids)) != len(self.member_ids):
            msg = "member_ids 不能重复"
            raise ValueError(msg)
        if self.type == "direct" and len(self.member_ids) != 1:
            msg = "单聊必须且只能指定一个对方用户"
            raise ValueError(msg)
        if self.type == "group" and not (self.title or "").strip():
            msg = "群聊必须提供 title"
            raise ValueError(msg)
        return self


class ConversationUpdateRequest(BaseModel):
    """会话偏好更新（当前登录用户的成员维度）。"""

    title: str | None = Field(default=None, min_length=1, max_length=128)
    avatar_url: str | None = Field(default=None, max_length=2048, description="群头像")
    announcement: str | None = Field(
        default=None, max_length=512, description="群公告（存入 conversations.metadata）"
    )
    pinned: bool | None = Field(default=None, description="置顶")
    muted: bool | None = Field(default=None, description="免打扰（true 时服务端不推送）")


class MemberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    principal_type: str
    principal_id: uuid.UUID
    role: str
    last_read_seq: int
    pinned_at: datetime | None = None
    muted_until: datetime | None = None
    joined_at: datetime
    left_at: datetime | None = None
    meta: dict[str, Any] | None = Field(
        default=None, description="成员元数据（Bot 成员含 name/avatar_url/trigger 快照）"
    )


class LastMessageOut(BaseModel):
    """会话列表里的"最后一条消息"摘要。

    正文仍是端到端加密信封（客户端自行解密），服务端只做透传。
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    seq: int
    sender_type: str
    sender_id: uuid.UUID
    sender_display_name: str = Field(
        default="", description="发送时的展示名快照（历史消息可能在迁移前为空）"
    )
    sender_avatar_url: str | None = Field(default=None, description="发送时的头像快照")
    kind: str
    content: dict[str, Any]
    status: str
    created_at: datetime


class ConversationOut(BaseModel):
    """会话详情；`unread` / `pinned` / `muted` / `my_role` 是"当前用户视角"。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    type: ConversationType
    title: str | None = None
    avatar_url: str | None = None
    owner_id: uuid.UUID | None = None
    last_seq: int
    last_read_seq: int = Field(default=0, ge=0, description="当前用户在该会话的已读游标")
    last_message_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    unread: int = 0
    my_role: str = "member"
    pinned: bool = False
    muted: bool = False
    announcement: str | None = Field(default=None, description="群公告（群聊有效）")
    last_message: LastMessageOut | None = None


class ConversationListOut(BaseModel):
    items: list[ConversationOut]
    total: int


class ConversationMemberUpdateRequest(BaseModel):
    """调整成员角色（仅群主可用）。"""

    role: Literal["admin", "member"] = Field(description="目标角色")


class ConversationMemberAddRequest(BaseModel):
    member_ids: list[uuid.UUID] = Field(min_length=1, max_length=64)


class ReadStateOut(BaseModel):
    conversation_id: uuid.UUID
    last_read_seq: int
    unread: int
