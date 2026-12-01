"""会话域对外数据结构（参与 OpenAPI 契约导出）。

设计取舍：会话列表**不内联消息正文**。正文是端到端加密信封且体积不可控，
列表只给 `last_seq` / `last_message_at` / `unread`，消息由
`GET /conversations/{id}/messages` 分页拉取。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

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


class ConversationOut(BaseModel):
    """会话详情；`unread` / `pinned` / `muted` / `my_role` 是"当前用户视角"。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    type: ConversationType
    title: str | None = None
    avatar_url: str | None = None
    owner_id: uuid.UUID | None = None
    last_seq: int
    last_message_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    unread: int = 0
    my_role: str = "member"
    pinned: bool = False
    muted: bool = False


class ConversationListOut(BaseModel):
    items: list[ConversationOut]
    total: int


class ConversationMemberAddRequest(BaseModel):
    member_ids: list[uuid.UUID] = Field(min_length=1, max_length=64)


class ReadStateOut(BaseModel):
    conversation_id: uuid.UUID
    last_read_seq: int
    unread: int
