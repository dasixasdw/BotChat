"""消息域数据访问层（只做 SQL）。"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.messages.models import Message


class MessageRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, message_id: uuid.UUID) -> Message | None:
        return await self._session.get(Message, message_id)

    async def find_by_client_msg_id(
        self, *, sender_type: str, sender_id: uuid.UUID, client_msg_id: str
    ) -> Message | None:
        statement = select(Message).where(
            Message.sender_type == sender_type,
            Message.sender_id == sender_id,
            Message.client_msg_id == client_msg_id,
        )
        return (await self._session.execute(statement)).scalar_one_or_none()

    async def create(
        self,
        *,
        conversation_id: uuid.UUID,
        seq: int,
        sender_type: str,
        sender_id: uuid.UUID,
        sender_display_name: str = "",
        sender_avatar_url: str | None = None,
        kind: str,
        content: dict[str, object],
        client_msg_id: str | None,
        reply_to_message_id: uuid.UUID | None,
        status: str = "active",
        meta: dict[str, object] | None = None,
    ) -> Message:
        message = Message(
            id=uuid.uuid4(),
            conversation_id=conversation_id,
            seq=seq,
            sender_type=sender_type,
            sender_id=sender_id,
            sender_display_name=sender_display_name,
            sender_avatar_url=sender_avatar_url,
            kind=kind,
            content=content,
            status=status,
            client_msg_id=client_msg_id,
            reply_to_message_id=reply_to_message_id,
            meta=meta or {},
        )
        self._session.add(message)
        await self._session.flush()
        return message

    async def list_before(
        self, conversation_id: uuid.UUID, before_seq: int | None, limit: int
    ) -> list[Message]:
        """更早的消息：seq < before_seq，倒序多取一条用于判断 has_more。"""
        statement = select(Message).where(Message.conversation_id == conversation_id)
        if before_seq is not None:
            statement = statement.where(Message.seq < before_seq)
        statement = statement.order_by(Message.seq.desc()).limit(limit + 1)
        rows = list((await self._session.execute(statement)).scalars())
        rows.reverse()  # 返回升序
        return rows

    async def list_after(
        self, conversation_id: uuid.UUID, after_seq: int, limit: int
    ) -> list[Message]:
        """更新的消息：seq > after_seq，升序多取一条。"""
        statement = (
            select(Message)
            .where(
                Message.conversation_id == conversation_id,
                Message.seq > after_seq,
            )
            .order_by(Message.seq.asc())
            .limit(limit + 1)
        )
        return list((await self._session.execute(statement)).scalars())

    async def flush(self) -> None:
        await self._session.flush()
