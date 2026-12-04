"""AI run 数据访问层。"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.ai.models import AIRun


class AIRunRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, run_id: uuid.UUID) -> AIRun | None:
        return await self._session.get(AIRun, run_id)

    async def get_locked(self, run_id: uuid.UUID) -> AIRun | None:
        statement = select(AIRun).where(AIRun.id == run_id).with_for_update()
        return (await self._session.execute(statement)).scalar_one_or_none()

    async def list_for_conversation(
        self, conversation_id: uuid.UUID, *, limit: int = 50
    ) -> list[AIRun]:
        statement = (
            select(AIRun)
            .where(AIRun.conversation_id == conversation_id)
            .order_by(AIRun.created_at.desc())
            .limit(max(1, min(limit, 100)))
        )
        return list((await self._session.execute(statement)).scalars())

    async def list_by_bot(self, bot_id: uuid.UUID, *, limit: int = 50) -> list[AIRun]:
        """列出某个 Bot 的运行记录（按创建时间倒序）。"""
        statement = (
            select(AIRun)
            .where(AIRun.bot_id == bot_id)
            .order_by(AIRun.created_at.desc())
            .limit(max(1, min(limit, 100)))
        )
        return list((await self._session.execute(statement)).scalars())

    async def find_by_trigger(
        self, bot_id: uuid.UUID, trigger_message_id: uuid.UUID
    ) -> AIRun | None:
        """同一消息对同一 Bot 是否已有运行记录（触发幂等）。"""
        statement = select(AIRun).where(
            AIRun.bot_id == bot_id, AIRun.trigger_message_id == trigger_message_id
        )
        return (await self._session.execute(statement)).scalar_one_or_none()

    async def claim_next(self) -> AIRun | None:
        statement = (
            select(AIRun)
            .where(AIRun.status == "queued")
            .order_by(AIRun.created_at.asc())
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        run = (await self._session.execute(statement)).scalar_one_or_none()
        if run is None:
            return None
        run.status = "running"
        run.started_at = datetime.now(UTC)
        run.finished_at = None
        run.attempt += 1
        run.error_code = None
        run.error_message = None
        run.first_token_ms = None
        run.elapsed_ms = None
        run.tokens_in = None
        run.tokens_out = None
        await self._session.commit()
        return run

    async def requeue_stale_running(self, *, older_than: datetime | None = None) -> int:
        """进程重启后把失去执行者的 running 记录重新排队。"""
        statement = select(AIRun).where(AIRun.status == "running")
        if older_than is not None:
            statement = statement.where(AIRun.started_at < older_than)
        runs = list((await self._session.execute(statement)).scalars())
        for run in runs:
            run.status = "queued"
            run.error_code = "WORKER_INTERRUPTED"
            run.error_message = "AI Worker 中断，运行已重新排队"
        if runs:
            await self._session.commit()
        return len(runs)

    async def create(
        self,
        *,
        conversation_id: uuid.UUID,
        user_id: uuid.UUID | None,
        trigger_message_id: uuid.UUID | None,
        actor_type: str = "user",
        bot_id: uuid.UUID | None = None,
        bot_name: str | None = None,
        provider: str,
        model: str,
        draft_id: str,
        max_attempts: int,
        context_messages: int,
        context_chars: int,
        input_ciphertext: str,
        api_key_ciphertext: str | None,
    ) -> AIRun:
        run = AIRun(
            id=uuid.uuid4(),
            conversation_id=conversation_id,
            user_id=user_id,
            trigger_message_id=trigger_message_id,
            actor_type=actor_type,
            bot_id=bot_id,
            bot_name=bot_name,
            provider=provider,
            model=model,
            status="queued",
            draft_id=draft_id,
            attempt=0,
            max_attempts=max_attempts,
            cancel_requested=False,
            context_messages=context_messages,
            context_chars=context_chars,
            input_ciphertext=input_ciphertext,
            api_key_ciphertext=api_key_ciphertext,
            meta={},
        )
        self._session.add(run)
        await self._session.flush()
        return run

    async def refresh(self, run: AIRun) -> None:
        await self._session.refresh(run)

    async def flush(self) -> None:
        await self._session.flush()
