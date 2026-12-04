"""M3-OPS-3：事件投递重试与死信记录。"""

from __future__ import annotations

from typing import Any

import pytest

from app.core.events import DomainEvent, EventBus


@pytest.mark.asyncio
async def test_failed_handler_is_retried_then_recorded() -> None:
    bus = EventBus(retry_attempts=1, dead_letter_limit=10)
    calls: list[str] = []

    async def failing(event: DomainEvent) -> None:
        calls.append(event.event_type)
        raise RuntimeError("boom")

    bus.subscribe("demo", failing)
    await bus.publish(DomainEvent(event_type="demo", payload={}))

    assert calls == ["demo", "demo"], "失败后应重试一次"
    letters = bus.dead_letters()
    assert len(letters) == 1
    assert letters[0].event_type == "demo"
    assert letters[0].attempts == 2
    assert "RuntimeError" in letters[0].error


@pytest.mark.asyncio
async def test_one_handler_failure_does_not_block_others() -> None:
    bus = EventBus(retry_attempts=0)
    delivered: list[str] = []

    async def failing(_: DomainEvent) -> None:
        raise RuntimeError("boom")

    async def ok(event: DomainEvent) -> None:
        delivered.append(event.event_type)

    bus.subscribe("demo", failing)
    bus.subscribe("demo", ok)
    await bus.publish(DomainEvent(event_type="demo", payload={}))

    assert delivered == ["demo"], "其它订阅者必须照常收到"
    assert len(bus.dead_letters()) == 1


@pytest.mark.asyncio
async def test_dead_letters_are_bounded() -> None:
    bus = EventBus(retry_attempts=0, dead_letter_limit=3)

    async def failing(_: DomainEvent) -> None:
        raise RuntimeError("boom")

    bus.subscribe("demo", failing)
    for _ in range(10):
        await bus.publish(DomainEvent(event_type="demo", payload={}))

    assert len(bus.dead_letters()) == 3


@pytest.mark.asyncio
async def test_successful_handler_is_not_dead_lettered() -> None:
    bus = EventBus(retry_attempts=1)

    async def ok(_: DomainEvent) -> None:
        return None

    bus.subscribe("demo", ok)
    await bus.publish(DomainEvent(event_type="demo", payload={}))
    assert bus.dead_letters() == []


def _noop() -> Any:  # pragma: no cover - 保持导入显式
    return None
