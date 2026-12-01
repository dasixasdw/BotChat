"""消息域领域事件载荷。

事件类型（供 realtime / sync / bots 订阅）：
- `message.created`：新消息入库并已分配 seq
- `message.read`：某成员的已读游标前进
- `message.recalled`：消息被撤回

约定：payload **只含元数据与加密后的 content**，不含明文（服务端本来也没有明文）。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

EVENT_MESSAGE_CREATED = "message.created"
EVENT_MESSAGE_READ = "message.read"
EVENT_MESSAGE_RECALLED = "message.recalled"


class MessageCreatedPayload(BaseModel):
    message_id: uuid.UUID
    conversation_id: uuid.UUID
    seq: int
    sender_type: str
    sender_id: uuid.UUID
    kind: str
    content: dict[str, object] = Field(description="加密信封，原样透传")
    client_msg_id: str | None = None
    created_at: datetime
    #: 需要投递的成员（不含发送者），由 realtime 决定在线推送 / 离线留存
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)


class MessageReadPayload(BaseModel):
    conversation_id: uuid.UUID
    user_id: uuid.UUID
    last_read_seq: int


class MessageRecalledPayload(BaseModel):
    message_id: uuid.UUID
    conversation_id: uuid.UUID
    seq: int
    sender_id: uuid.UUID
