"""会话域数据访问层（只做 SQL，不含业务判断）。"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.conversations.models import Conversation, ConversationMember


class ConversationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ----------------------------------------------------------------- 会话
    async def get(self, conversation_id: uuid.UUID) -> Conversation | None:
        return await self._session.get(Conversation, conversation_id)

    async def get_active(self, conversation_id: uuid.UUID) -> Conversation | None:
        conversation = await self._session.get(Conversation, conversation_id)
        if conversation is None or conversation.deleted_at is not None:
            return None
        return conversation

    async def lock(self, conversation_id: uuid.UUID) -> Conversation | None:
        """取行级写锁（PG 生效；SQLite 写事务本身串行）。

        消息模块在事务内分配 `seq` 前调用，保证并发下不重号不跳号。
        """
        statement = select(Conversation).where(Conversation.id == conversation_id).with_for_update()
        return (await self._session.execute(statement)).scalar_one_or_none()

    async def create(
        self,
        *,
        type_: str,
        owner_id: uuid.UUID | None,
        title: str | None = None,
    ) -> Conversation:
        conversation = Conversation(
            id=uuid.uuid4(),
            type=type_,
            title=title,
            owner_id=owner_id,
            last_seq=0,
            meta={},
        )
        self._session.add(conversation)
        await self._session.flush()
        return conversation

    # ----------------------------------------------------------------- 成员
    async def get_member(
        self,
        conversation_id: uuid.UUID,
        principal_type: str,
        principal_id: uuid.UUID,
    ) -> ConversationMember | None:
        statement = select(ConversationMember).where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.principal_type == principal_type,
            ConversationMember.principal_id == principal_id,
        )
        return (await self._session.execute(statement)).scalar_one_or_none()

    async def list_members(self, conversation_id: uuid.UUID) -> list[ConversationMember]:
        statement = (
            select(ConversationMember)
            .where(ConversationMember.conversation_id == conversation_id)
            .order_by(ConversationMember.joined_at)
        )
        return list((await self._session.execute(statement)).scalars())

    async def add_member(
        self,
        *,
        conversation_id: uuid.UUID,
        principal_type: str,
        principal_id: uuid.UUID,
        role: str,
    ) -> ConversationMember:
        member = ConversationMember(
            conversation_id=conversation_id,
            principal_type=principal_type,
            principal_id=principal_id,
            role=role,
            last_read_seq=0,
        )
        self._session.add(member)
        await self._session.flush()
        return member

    async def list_for_principal(
        self, principal_type: str, principal_id: uuid.UUID
    ) -> list[tuple[Conversation, ConversationMember]]:
        """当前主体参与的、未退出的会话，按最近活跃排序。"""
        statement = (
            select(Conversation, ConversationMember)
            .join(
                ConversationMember,
                ConversationMember.conversation_id == Conversation.id,
            )
            .where(
                ConversationMember.principal_type == principal_type,
                ConversationMember.principal_id == principal_id,
                ConversationMember.left_at.is_(None),
                Conversation.deleted_at.is_(None),
            )
            .order_by(func.coalesce(Conversation.last_message_at, Conversation.created_at).desc())
        )
        rows = (await self._session.execute(statement)).all()
        return [(row[0], row[1]) for row in rows]

    async def find_direct(self, user_a: uuid.UUID, user_b: uuid.UUID) -> Conversation | None:
        """两人之间的单聊（双方均未退出）。"""
        statement = (
            select(Conversation)
            .where(
                Conversation.type == "direct",
                Conversation.deleted_at.is_(None),
                Conversation.id.in_(
                    select(ConversationMember.conversation_id).where(
                        ConversationMember.principal_type == "user",
                        ConversationMember.principal_id == user_a,
                        ConversationMember.left_at.is_(None),
                    )
                ),
                Conversation.id.in_(
                    select(ConversationMember.conversation_id).where(
                        ConversationMember.principal_type == "user",
                        ConversationMember.principal_id == user_b,
                        ConversationMember.left_at.is_(None),
                    )
                ),
            )
            .limit(1)
        )
        return (await self._session.execute(statement)).scalar_one_or_none()

    # ----------------------------------------------------------------- 偏好
    async def update_member_prefs(
        self,
        member: ConversationMember,
        *,
        last_read_seq: int | None = None,
        pinned_at: datetime | None = None,
        muted_until: datetime | None = None,
        set_pinned: bool = False,
        set_muted: bool = False,
    ) -> ConversationMember:
        if last_read_seq is not None:
            member.last_read_seq = last_read_seq
        if set_pinned:
            member.pinned_at = pinned_at
        if set_muted:
            member.muted_until = muted_until
        await self._session.flush()
        return member

    async def flush(self) -> None:
        await self._session.flush()
