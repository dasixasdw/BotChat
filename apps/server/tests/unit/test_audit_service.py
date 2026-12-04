"""M3-OPS-2：审计写入是 best-effort（失败不抛业务异常）。"""

from __future__ import annotations

import uuid
from typing import Any

import pytest

from app.modules.audit.service import AuditService


class _BrokenSession:
    def add(self, *_args: Any, **_kwargs: Any) -> None:
        raise RuntimeError("audit store down")

    async def commit(self) -> None:  # pragma: no cover - 不会走到
        return None

    async def rollback(self) -> None:
        return None


@pytest.mark.asyncio
async def test_record_never_raises() -> None:
    service = AuditService(_BrokenSession())  # type: ignore[arg-type]
    # 不抛异常即通过（内部记录日志并回滚）
    await service.record(action="auth.login", actor_id=uuid.uuid4())
