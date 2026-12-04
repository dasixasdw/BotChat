"""审计日志写入服务（M3-OPS-2）。

约定
----
- **best-effort**：审计失败不能影响业务（登录/退群/撤回不能因为审计写失败而 500），
  失败只记结构化日志；
- 只写元数据，不写消息正文 / 文件内容；
- 自动带上 `request_id`（来自请求上下文），便于与访问日志对齐。
"""

from __future__ import annotations

import uuid
from typing import Any

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_sessionmaker
from app.core.logging import get_request_id
from app.modules.audit.models import AuditLog

logger = structlog.get_logger(__name__)


class AuditService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def record(
        self,
        *,
        action: str,
        actor_type: str = "user",
        actor_id: uuid.UUID | None = None,
        target_type: str | None = None,
        target_id: uuid.UUID | None = None,
        conversation_id: uuid.UUID | None = None,
        ip: str | None = None,
        user_agent: str | None = None,
        detail: dict[str, Any] | None = None,
    ) -> None:
        """写入一条审计记录（best-effort，不抛出业务异常）。"""
        try:
            self._session.add(
                AuditLog(
                    action=action,
                    actor_type=actor_type,
                    actor_id=actor_id,
                    target_type=target_type,
                    target_id=target_id,
                    conversation_id=conversation_id,
                    ip=ip[:64] if ip else None,
                    user_agent=user_agent[:256] if user_agent else None,
                    request_id=get_request_id(),
                    detail=detail or {},
                )
            )
            await self._session.commit()
        except Exception:
            logger.exception(
                "audit_write_failed",
                action=action,
                actor_id=str(actor_id) if actor_id else None,
            )
            try:
                await self._session.rollback()
            except Exception:  # pragma: no cover - rollback 失败只能放弃
                logger.exception("audit_rollback_failed")


async def record_audit(**kwargs: Any) -> None:
    """独立事务写审计（事件订阅者用）。"""
    async with get_sessionmaker()() as session:
        await AuditService(session).record(**kwargs)


__all__ = ["AuditService", "record_audit"]
