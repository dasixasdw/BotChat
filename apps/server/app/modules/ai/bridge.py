"""AI Run 跨进程事件桥（Redis Pub/Sub）。

默认内联 Worker 直接使用进程内 EventBus；独立 Worker 通过 Redis 发布事件，
API 进程订阅后重新发布到本地 EventBus，再由 realtime dispatcher 推送 WebSocket。
"""

from __future__ import annotations

import asyncio
import contextlib
import json
from datetime import datetime
from typing import Any, Protocol

import structlog
from pydantic import BaseModel
from redis.asyncio import Redis

from app.core.events import DomainEvent, EventBus
from app.modules.ai.events import (
    AIDeltaPayload,
    AIFailedPayload,
    AIFinalizedPayload,
    AIFinalizeRequiredPayload,
)

logger = structlog.get_logger(__name__)

AI_EVENT_CHANNEL = "botchat.ai.events.v1"

_PAYLOAD_TYPES: dict[str, type[BaseModel]] = {
    "ai.delta": AIDeltaPayload,
    "ai.finalize_required": AIFinalizeRequiredPayload,
    "ai.failed": AIFailedPayload,
    "ai.finalized": AIFinalizedPayload,
}


class AIEventRelay(Protocol):
    async def publish(self, event: DomainEvent) -> None: ...


class AIRedisEventPublisher:
    def __init__(self, redis: Redis) -> None:
        self._redis = redis

    async def publish(self, event: DomainEvent) -> None:
        payload = (
            event.payload.model_dump(mode="json")
            if isinstance(event.payload, BaseModel)
            else event.payload
        )
        await self._redis.publish(
            AI_EVENT_CHANNEL,
            json.dumps(
                {
                    "event_type": event.event_type,
                    "event_id": event.event_id,
                    "occurred_at": event.occurred_at.isoformat(),
                    "payload": payload,
                },
                ensure_ascii=False,
            ),
        )


class AIRedisEventBridge:
    def __init__(self, redis: Redis, bus: EventBus) -> None:
        self._redis = redis
        self._bus = bus
        self._task: asyncio.Task[None] | None = None
        self._pubsub: Any = None

    async def start(self) -> None:
        if self._task is not None:
            return
        self._pubsub = self._redis.pubsub()
        await self._pubsub.subscribe(AI_EVENT_CHANNEL)
        self._task = asyncio.create_task(self._listen(), name="ai-redis-event-bridge")

    async def stop(self) -> None:
        if self._pubsub is not None:
            await self._pubsub.unsubscribe(AI_EVENT_CHANNEL)
            await self._pubsub.aclose()
            self._pubsub = None
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    async def _listen(self) -> None:
        if self._pubsub is None:
            return
        async for message in self._pubsub.listen():
            if message.get("type") != "message":
                continue
            try:
                raw = json.loads(message["data"])
                payload_type = _PAYLOAD_TYPES.get(raw["event_type"])
                if payload_type is None:
                    continue
                event = DomainEvent(
                    event_type=raw["event_type"],
                    payload=payload_type.model_validate(raw["payload"]),
                    event_id=raw["event_id"],
                    occurred_at=datetime.fromisoformat(raw["occurred_at"]),
                )
                await self._bus.publish(event)
            except Exception:
                logger.exception("ai_redis_event_decode_failed")
