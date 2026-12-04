"""在线状态领域事件（M2-PRES-2）。"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

EVENT_PRESENCE_UPDATE = "presence.update"


class PresenceUpdatePayload(BaseModel):
    """用户在线状态变化；只推给与该用户有共同会话的人。"""

    user_id: uuid.UUID
    online: bool
    last_seen_at: datetime | None = None
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)


__all__ = ["EVENT_PRESENCE_UPDATE", "PresenceUpdatePayload"]
