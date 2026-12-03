"""通知域对外数据结构（M3-NOTIFY，参与 OpenAPI 契约导出）。

只做**未读聚合**：正文在客户端、未读计数在服务端（`conversations.last_seq` 与
`conversation_members.last_read_seq` 的差值），因此这里没有任何消息内容。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class ConversationUnreadOut(BaseModel):
    """单个会话的未读摘要（只返回有未读的会话）。"""

    conversation_id: uuid.UUID
    unread: int = Field(ge=0, description="该会话未读条数")
    muted: bool = Field(description="是否免打扰（免打扰会话仍计入未读，但不弹通知）")


class NotificationSummaryOut(BaseModel):
    """未读聚合：桌面端冷启动 / 重连后用它对齐角标与通知。"""

    total_unread: int = Field(ge=0, description="所有会话未读总数（不含免打扰过滤）")
    muted_unread: int = Field(ge=0, description="其中来自免打扰会话的未读数")
    conversations: list[ConversationUnreadOut] = Field(
        default_factory=list, description="有未读的会话，按未读数降序"
    )
    server_time: datetime = Field(description="服务端时间，客户端据此校正本地时钟")
