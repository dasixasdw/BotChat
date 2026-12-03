"""通知域业务逻辑：未读聚合（M3-NOTIFY-1）。

数据来源只依赖 conversations 的公开视图（`ConversationService.list_for_user`）：
`unread = last_seq - last_read_seq`，`muted` 来自成员偏好。这样通知模块不碰
messages 表，也不需要知道消息内容（服务端本来就没有明文）。
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.conversations import ConversationService
from app.modules.notifications.schemas import ConversationUnreadOut, NotificationSummaryOut
from app.modules.users import User


class NotificationService:
    def __init__(self, session: AsyncSession) -> None:
        self._conversations = ConversationService(session)

    async def summary(self, user: User) -> NotificationSummaryOut:
        """返回该用户所有"有未读"的会话与总数（免打扰会话单独统计）。"""
        listing = await self._conversations.list_for_user(user)
        items = [
            ConversationUnreadOut(
                conversation_id=conversation.id,
                unread=conversation.unread,
                muted=conversation.muted,
            )
            for conversation in listing.items
            if conversation.unread > 0
        ]
        items.sort(key=lambda item: (-item.unread, str(item.conversation_id)))
        return NotificationSummaryOut(
            total_unread=sum(item.unread for item in items),
            muted_unread=sum(item.unread for item in items if item.muted),
            conversations=items,
            server_time=datetime.now(UTC),
        )


__all__ = ["NotificationService"]
