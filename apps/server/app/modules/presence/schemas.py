"""在线状态对外结构（参与 OpenAPI 契约导出）。"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class PresenceOut(BaseModel):
    """单个用户的在线状态。"""

    model_config = ConfigDict(from_attributes=True)

    user_id: uuid.UUID
    online: bool
    last_seen_at: datetime | None = Field(
        default=None, description="最近一次在线时间（离线时可展示「最后在线」）"
    )


class PresenceListOut(BaseModel):
    """一组用户的在线状态（会话成员列表用）。"""

    items: list[PresenceOut]


__all__ = ["PresenceListOut", "PresenceOut"]
