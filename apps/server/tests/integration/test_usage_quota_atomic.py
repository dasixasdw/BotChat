"""M3-USAGE-5：配额校验在用户行锁内完成（顺序边界 + 锁路径）。"""

from __future__ import annotations

import uuid
from typing import Any

import pytest

from app.core.db import get_sessionmaker
from app.core.errors import AppError, ErrorCode
from app.modules.usage.service import UsageService


@pytest.mark.integration
async def test_quota_boundary_is_enforced(app: Any) -> None:
    app.state.settings.usage_monthly_token_quota = 100
    user_id = uuid.uuid4()

    async with get_sessionmaker()() as session:
        service = UsageService(session, app.state.settings)
        # 60 ≤ 100：通过
        await service.record(user=_FakeUser(user_id), prompt_tokens=40, completion_tokens=20)
        await session.commit()

        # 60 + 60 > 100：拒绝（同一事务内已用已可见）
        with pytest.raises(AppError) as raised:
            await service.record(user=_FakeUser(user_id), prompt_tokens=40, completion_tokens=20)
        assert raised.value.code == ErrorCode.QUOTA_EXCEEDED
        await session.rollback()


class _FakeUser:
    """只实现 UsageService 需要的 `id` 属性。"""

    def __init__(self, user_id: uuid.UUID) -> None:
        self.id = user_id
