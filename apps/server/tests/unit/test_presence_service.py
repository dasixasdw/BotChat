"""M2-PRES 回归测试：多连接离线判定、TTL 过期后补发上线事件。

背景：
- 网关曾在任意一条 WS 连接断开时无条件 `set_offline`，多设备/重连会被误判离线；
- `touch` 曾丢弃「由离线变在线」的返回值，TTL 过期后客户端重新发帧也不会补发上线事件。
"""

from __future__ import annotations

import uuid
from typing import Any

from app.core.config import Settings
from app.modules.presence.service import PresenceService
from app.modules.presence.store import PresenceRecord
from app.modules.realtime.gateway import _mark_offline_if_last_connection


class _Manager:
    def __init__(self, online: bool) -> None:
        self.online = online

    def is_online(self, _user_id: uuid.UUID) -> bool:
        return self.online


class _Presence:
    def __init__(self) -> None:
        self.offline: list[uuid.UUID] = []

    async def set_offline(self, user_id: uuid.UUID) -> PresenceRecord:
        self.offline.append(user_id)
        return PresenceRecord(user_id=user_id, online=False)


class _Store:
    """一次性的在线状态存储：首次 touch 由离线变在线。"""

    def __init__(self) -> None:
        self.online = False

    async def touch(self, user_id: uuid.UUID, *, ttl_seconds: int) -> bool:
        was_online = self.online
        self.online = True
        return not was_online

    async def mark_offline(self, user_id: uuid.UUID) -> None:
        self.online = False

    async def get(self, user_id: uuid.UUID) -> PresenceRecord:
        return PresenceRecord(user_id=user_id, online=self.online)

    async def get_many(self, user_ids: Any) -> dict[uuid.UUID, PresenceRecord]:
        return {}


def _settings() -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        log_json=False,
        redis_url=None,
        jwt_secret="test-secret-0123456789-0123456789-abcdef",
        presence_ttl_seconds=60,
    )


async def test_keeps_online_when_another_connection_is_alive() -> None:
    """多设备：一条连接断开时，只要还有其它连接就不能广播离线。"""
    user_id = uuid.uuid4()
    presence = _Presence()

    marked = await _mark_offline_if_last_connection(
        _Manager(online=True),
        presence,
        user_id,  # type: ignore[arg-type]
    )

    assert marked is False
    assert presence.offline == []


async def test_marks_offline_when_last_connection_closed() -> None:
    user_id = uuid.uuid4()
    presence = _Presence()

    marked = await _mark_offline_if_last_connection(
        _Manager(online=False),
        presence,
        user_id,  # type: ignore[arg-type]
    )

    assert marked is True
    assert presence.offline == [user_id]


async def test_touch_republishes_online_after_ttl_expiry(monkeypatch: Any) -> None:
    """心跳把已过期的状态拉回在线时，要补发一次 presence.update。"""
    service = PresenceService(
        _settings(),
        session_factory=None,
        store=_Store(),  # type: ignore[arg-type]
    )
    published: list[PresenceRecord] = []

    async def fake_publish(record: PresenceRecord) -> None:
        published.append(record)

    monkeypatch.setattr(service, "_publish", fake_publish)
    user_id = uuid.uuid4()

    await service.touch(user_id)  # 离线 → 在线：补发
    await service.touch(user_id)  # 已在线：不重复

    assert [record.online for record in published] == [True]
