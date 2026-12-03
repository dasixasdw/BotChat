"""增量同步服务（M1-SYNC）。

同步策略
--------
- `state`：一次性返回当前用户全部会话摘要（含 `last_seq` / `last_read_seq` / `unread`）
  与服务端游标，作为客户端基线；
- `after`：按游标做增量补拉：
  * 消息按「会话内 seq」增量（`seq` 单调递增，客户端按 `(conversation_id, seq)` 去重即可不丢不重）；
  * 会话摘要：新会话、`last_seq` 变化或 `updated_at` 变化（标题等元数据）时返回；
  * 游标只在无 `has_more` 时推进 `issued_at`，避免把「尚未拉完期间发生的变更」漏掉；
  * 游标过期（默认 7 天）或会话数超过上限时返回 `full_resync_required=True`，
    客户端重新走 `state`；
- 无状态设计：游标内联每个会话的 seq，服务端不保存同步会话，便于水平扩展。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import ValidationError
from app.modules.conversations import ConversationOut, ConversationService
from app.modules.messages import MessageService
from app.modules.sync.cursor import SyncCursorError, decode_cursor, encode_cursor
from app.modules.sync.schemas import SyncAfterOut, SyncConversationBatch, SyncStateOut
from app.modules.users import User

#: 单会话单次补拉硬上限（与 docs/protocol.md 的 limit 上限一致）
MAX_MESSAGES_PER_CONVERSATION = 100


class SyncService:
    def __init__(self, session: AsyncSession, settings: Settings) -> None:
        self._settings = settings
        self._conversations = ConversationService(session)
        self._messages = MessageService(session, settings)

    # ----------------------------------------------------------------- 基线
    async def state(self, *, user: User) -> SyncStateOut:
        """返回同步基线：全部会话摘要 + 不透明游标。"""
        query_time = datetime.now(UTC)
        listing = await self._conversations.list_for_user(user)
        cursor = encode_cursor(
            issued_at=query_time,
            cursors={conversation.id: conversation.last_seq for conversation in listing.items},
        )
        return SyncStateOut(
            server_time=query_time,
            cursor=cursor,
            conversations=listing.items,
            total=listing.total,
        )

    # ----------------------------------------------------------------- 增量
    async def after(self, *, user: User, raw_cursor: str, limit: int | None = None) -> SyncAfterOut:
        """按游标返回增量会话摘要与消息。"""
        query_time = datetime.now(UTC)
        try:
            cursor = decode_cursor(raw_cursor)
        except SyncCursorError as exc:
            raise ValidationError(str(exc)) from exc

        if self._is_expired(cursor.issued_at, query_time):
            return await self._full_resync(user=user, query_time=query_time)

        listing = await self._conversations.list_for_user(user)
        if listing.total > max(1, self._settings.sync_max_conversations):
            return await self._full_resync(user=user, query_time=query_time)

        per_conversation = limit or self._settings.sync_messages_per_conversation
        per_conversation = max(1, min(per_conversation, MAX_MESSAGES_PER_CONVERSATION))
        max_total = max(1, self._settings.sync_max_total_messages)

        cursors = dict(cursor.cursors)
        changed: list[ConversationOut] = []
        batches: list[SyncConversationBatch] = []
        delivered = 0
        has_more = False

        for conversation in listing.items:
            from_seq = cursors.get(conversation.id)
            if self._metadata_changed(conversation, from_seq, cursor.issued_at):
                changed.append(conversation)

            # 客户端已同步到最新（或游标超前）：只需要摘要，不补消息
            if from_seq is not None and from_seq >= conversation.last_seq:
                cursors[conversation.id] = conversation.last_seq
                continue

            if delivered >= max_total:
                has_more = True
                break

            take = min(per_conversation, max_total - delivered)
            # 成员关系已在 list_for_user 确认，这里不再逐会话重复鉴权（N+1 优化）
            items, page_has_more = await self._messages.list_after_unchecked(
                conversation_id=conversation.id,
                after_seq=from_seq or 0,
                limit=take,
            )
            delivered += len(items)
            if items:
                batches.append(
                    SyncConversationBatch(
                        conversation_id=conversation.id,
                        items=items,
                        has_more=page_has_more,
                        latest_seq=conversation.last_seq,
                    )
                )
                cursors[conversation.id] = items[-1].seq
            else:
                cursors[conversation.id] = conversation.last_seq
            if page_has_more:
                has_more = True

        issued_at = cursor.issued_at if has_more else query_time
        return SyncAfterOut(
            server_time=query_time,
            cursor=encode_cursor(issued_at=issued_at, cursors=cursors),
            full_resync_required=False,
            has_more=has_more,
            conversations=changed,
            messages=batches,
        )

    # ----------------------------------------------------------------- 内部
    def _is_expired(self, issued_at: datetime, now: datetime) -> bool:
        ttl = self._settings.sync_cursor_ttl_seconds
        return ttl > 0 and now - issued_at > timedelta(seconds=ttl)

    @staticmethod
    def _metadata_changed(
        conversation: ConversationOut, from_seq: int | None, issued_at: datetime
    ) -> bool:
        return (
            from_seq is None
            or conversation.last_seq > from_seq
            or conversation.updated_at > issued_at
        )

    async def _full_resync(self, *, user: User, query_time: datetime) -> SyncAfterOut:
        """游标过期/数据量过大：要求客户端用 state 重建基线。"""
        listing = await self._conversations.list_for_user(user)
        cursor = encode_cursor(
            issued_at=query_time,
            cursors={conversation.id: conversation.last_seq for conversation in listing.items},
        )
        return SyncAfterOut(
            server_time=query_time,
            cursor=cursor,
            full_resync_required=True,
            has_more=False,
        )
