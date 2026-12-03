"""用量域对外数据结构（M3-USAGE，参与 OpenAPI 契约导出）。"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class UsageRecordOut(BaseModel):
    """一次 token 计量记录（不含任何消息正文）。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    bot_id: uuid.UUID | None = None
    conversation_id: uuid.UUID | None = None
    run_id: uuid.UUID | None = None
    provider: str
    model: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    created_at: datetime


class UsageRecordListOut(BaseModel):
    items: list[UsageRecordOut]
    total: int = Field(description="当前用户符合条件的记录总数（分页用）")


class BotUsageOut(BaseModel):
    """按 Bot 维度的用量汇总；`bot_id` 为空表示非 Bot 触发的调用。"""

    bot_id: uuid.UUID | None = None
    tokens: int = Field(ge=0)


class UsageSummaryOut(BaseModel):
    """当前计费周期（自然月，UTC）的用量与配额。"""

    quota_tokens: int = Field(ge=0, description="当期配额（token）")
    used_tokens: int = Field(ge=0, description="当期已用（token）")
    remaining_tokens: int = Field(ge=0, description="剩余额度（不会为负）")
    period_start: datetime = Field(description="计费周期起点（UTC 自然月）")
    period_end: datetime = Field(description="计费周期终点（下月 1 日 00:00 UTC）")
    by_bot: list[BotUsageOut] = Field(default_factory=list, description="按 Bot 维度汇总，降序")
