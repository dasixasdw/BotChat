"""用量 HTTP 接口（M3-USAGE）：只读查询。

写入口只有服务端的 `UsageService.record()`（由 M2 的 AI runner 调用），
**不对外开放**——否则客户端可以伪造 token 用量。
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentUserDep
from app.modules.usage.deps import UsageServiceDep
from app.modules.usage.schemas import UsageRecordListOut, UsageSummaryOut

router = APIRouter(prefix="/usage", tags=["usage"])


@router.get(
    "/summary",
    response_model=UsageSummaryOut,
    summary="本月 token 用量与配额（按 Bot 维度汇总）",
)
async def get_summary(user: CurrentUserDep, service: UsageServiceDep) -> UsageSummaryOut:
    return await service.summary(user)


@router.get(
    "/records",
    response_model=UsageRecordListOut,
    summary="token 计量明细（可按 Bot / 会话过滤）",
)
async def list_records(
    user: CurrentUserDep,
    service: UsageServiceDep,
    bot_id: Annotated[uuid.UUID | None, Query(description="按 Bot 过滤")] = None,
    conversation_id: Annotated[uuid.UUID | None, Query(description="按会话过滤")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> UsageRecordListOut:
    return await service.list_records(
        user=user,
        bot_id=bot_id,
        conversation_id=conversation_id,
        limit=limit,
        offset=offset,
    )
