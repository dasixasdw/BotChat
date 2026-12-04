"""在线状态模块（M2-PRES）。

对外导出：服务、事件、存储与依赖；其它模块只应通过本文件访问 presence。
"""

from app.modules.presence.deps import (
    PresenceServiceDep,
    get_presence_service,
    reset_presence_service,
)
from app.modules.presence.events import EVENT_PRESENCE_UPDATE, PresenceUpdatePayload
from app.modules.presence.schemas import PresenceListOut, PresenceOut
from app.modules.presence.service import PresenceService
from app.modules.presence.store import (
    MemoryPresenceStore,
    PresenceRecord,
    PresenceStore,
    RedisPresenceStore,
    build_presence_store,
)

__all__ = [
    "EVENT_PRESENCE_UPDATE",
    "MemoryPresenceStore",
    "PresenceListOut",
    "PresenceOut",
    "PresenceRecord",
    "PresenceService",
    "PresenceServiceDep",
    "PresenceStore",
    "PresenceUpdatePayload",
    "RedisPresenceStore",
    "build_presence_store",
    "get_presence_service",
    "reset_presence_service",
]
