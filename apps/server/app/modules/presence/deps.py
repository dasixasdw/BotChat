"""在线状态依赖与进程内单例。"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends

from app.api.deps import SettingsDep
from app.core.config import Settings
from app.core.db import get_sessionmaker
from app.modules.presence.service import PresenceService
from app.modules.presence.store import PresenceStore, build_presence_store

_service: PresenceService | None = None
_store: PresenceStore | None = None


def get_presence_service(settings: Settings) -> PresenceService:
    """惰性构建：此时 Redis 已完成初始化，能正确选择 Redis/内存实现。"""
    global _service, _store
    if _service is None:
        _store = build_presence_store(settings)
        _service = PresenceService(settings, get_sessionmaker(), _store)
    return _service


def reset_presence_service() -> None:
    """测试/多 app 场景重置（避免状态串场）。"""
    global _service, _store
    _service = None
    _store = None


def presence_service_dep(settings: SettingsDep) -> PresenceService:
    return get_presence_service(settings)


PresenceServiceDep = Annotated[PresenceService, Depends(presence_service_dep)]


__all__ = [
    "PresenceServiceDep",
    "get_presence_service",
    "presence_service_dep",
    "reset_presence_service",
]
