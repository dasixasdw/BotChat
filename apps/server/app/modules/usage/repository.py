"""用量域数据访问（只做查询/写入，不做配额判断）。"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.usage.models import UsageRecord
from app.modules.users import User


class UsageRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(
        self,
        *,
        user_id: uuid.UUID,
        bot_id: uuid.UUID | None,
        conversation_id: uuid.UUID | None,
        run_id: uuid.UUID | None,
        provider: str,
        model: str,
        prompt_tokens: int,
        completion_tokens: int,
        total_tokens: int,
    ) -> UsageRecord:
        record = UsageRecord(
            user_id=user_id,
            bot_id=bot_id,
            conversation_id=conversation_id,
            run_id=run_id,
            provider=provider,
            model=model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
        )
        self._session.add(record)
        await self._session.flush()
        return record

    async def lock_user(self, user_id: uuid.UUID) -> None:
        """串行化同一用户的配额检查（PG 行锁；SQLite 由写事务串行化）。"""
        await self._session.execute(select(User.id).where(User.id == user_id).with_for_update())

    async def sum_tokens_since(self, user_id: uuid.UUID, since: datetime) -> int:
        """某用户在 `since` 之后的 token 总量（配额计算）。"""
        statement = select(func.coalesce(func.sum(UsageRecord.total_tokens), 0)).where(
            UsageRecord.user_id == user_id,
            UsageRecord.created_at >= since,
        )
        return int((await self._session.execute(statement)).scalar_one())

    async def sum_tokens_by_bot_since(
        self, user_id: uuid.UUID, since: datetime
    ) -> list[tuple[uuid.UUID | None, int]]:
        """按 Bot 维度的 token 汇总（Bot 为空表示非 Bot 调用）。"""
        statement = (
            select(UsageRecord.bot_id, func.sum(UsageRecord.total_tokens))
            .where(UsageRecord.user_id == user_id, UsageRecord.created_at >= since)
            .group_by(UsageRecord.bot_id)
            .order_by(func.sum(UsageRecord.total_tokens).desc())
        )
        rows = (await self._session.execute(statement)).all()
        return [(row[0], int(row[1] or 0)) for row in rows]

    async def list_records(
        self,
        user_id: uuid.UUID,
        *,
        since: datetime | None = None,
        bot_id: uuid.UUID | None = None,
        conversation_id: uuid.UUID | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[UsageRecord]:
        statement = select(UsageRecord).where(UsageRecord.user_id == user_id)
        if since is not None:
            statement = statement.where(UsageRecord.created_at >= since)
        if bot_id is not None:
            statement = statement.where(UsageRecord.bot_id == bot_id)
        if conversation_id is not None:
            statement = statement.where(UsageRecord.conversation_id == conversation_id)
        statement = statement.order_by(UsageRecord.created_at.desc()).limit(limit).offset(offset)
        return list((await self._session.execute(statement)).scalars().all())

    async def count_records(
        self,
        user_id: uuid.UUID,
        *,
        since: datetime | None = None,
        bot_id: uuid.UUID | None = None,
        conversation_id: uuid.UUID | None = None,
    ) -> int:
        statement = (
            select(func.count()).select_from(UsageRecord).where(UsageRecord.user_id == user_id)
        )
        if since is not None:
            statement = statement.where(UsageRecord.created_at >= since)
        if bot_id is not None:
            statement = statement.where(UsageRecord.bot_id == bot_id)
        if conversation_id is not None:
            statement = statement.where(UsageRecord.conversation_id == conversation_id)
        return int((await self._session.execute(statement)).scalar_one())
