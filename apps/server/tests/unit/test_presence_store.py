"""在线状态存储单元测试（M2-PRES-1 / M2-PRES-4 的过期部分）。"""

from __future__ import annotations

import uuid

import pytest

from app.modules.presence.store import MemoryPresenceStore


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def store(clock: FakeClock) -> MemoryPresenceStore:
    return MemoryPresenceStore(now=clock)


@pytest.mark.asyncio
async def test_touch_transitions_online_once(store: MemoryPresenceStore) -> None:
    user_id = uuid.uuid4()
    assert await store.touch(user_id, ttl_seconds=60) is True
    # 心跳续期不再视为「新上线」
    assert await store.touch(user_id, ttl_seconds=60) is False

    record = await store.get(user_id)
    assert record.online is True
    assert record.last_seen_at is not None


@pytest.mark.asyncio
async def test_expires_offline_after_ttl(store: MemoryPresenceStore, clock: FakeClock) -> None:
    user_id = uuid.uuid4()
    await store.touch(user_id, ttl_seconds=60)
    clock.advance(30)
    assert (await store.get(user_id)).online is True

    clock.advance(31)
    record = await store.get(user_id)
    assert record.online is False
    assert record.last_seen_at is not None, "过期后仍保留最后在线时间"


@pytest.mark.asyncio
async def test_mark_offline_keeps_last_seen(store: MemoryPresenceStore) -> None:
    user_id = uuid.uuid4()
    await store.touch(user_id, ttl_seconds=60)
    await store.mark_offline(user_id)
    record = await store.get(user_id)
    assert record.online is False
    assert record.last_seen_at is not None


@pytest.mark.asyncio
async def test_get_many_returns_each(store: MemoryPresenceStore) -> None:
    online = uuid.uuid4()
    offline = uuid.uuid4()
    await store.touch(online, ttl_seconds=60)
    records = await store.get_many([online, offline])
    assert records[online].online is True
    assert records[offline].online is False


@pytest.mark.asyncio
async def test_memory_store_is_bounded(store: MemoryPresenceStore) -> None:
    for _ in range(MemoryPresenceStore.MAX_ENTRIES + 50):
        await store.touch(uuid.uuid4(), ttl_seconds=60)
    assert len(store._online) <= MemoryPresenceStore.MAX_ENTRIES
