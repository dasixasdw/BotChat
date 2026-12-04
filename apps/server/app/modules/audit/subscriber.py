"""审计事件订阅者（M3-OPS-2）。

用领域事件而不是在业务代码里到处插桩：会话成员变更、消息撤回已经在各自模块
发布事件，审计模块订阅即可，避免跨模块耦合与漏记。

登录/注册是同步路径（无事件），由 `IdentityService` 直接调用 `AuditService`。
"""

from __future__ import annotations

import structlog

from app.core.events import DomainEvent, EventBus, get_event_bus
from app.modules.audit.service import record_audit
from app.modules.conversations import (
    EVENT_MEMBER_REMOVED,
    EVENT_MEMBER_ROLE_CHANGED,
    MemberRemovedPayload,
    MemberRoleChangedPayload,
)
from app.modules.messages import EVENT_MESSAGE_RECALLED, MessageRecalledPayload

logger = structlog.get_logger(__name__)


async def _on_member_removed(event: DomainEvent) -> None:
    payload = event.payload
    if not isinstance(payload, MemberRemovedPayload):
        return
    await record_audit(
        action="conversation.member.removed",
        actor_id=payload.actor_id,
        target_type="user",
        target_id=payload.member_id,
        conversation_id=payload.conversation_id,
    )


async def _on_member_role_changed(event: DomainEvent) -> None:
    payload = event.payload
    if not isinstance(payload, MemberRoleChangedPayload):
        return
    await record_audit(
        action="conversation.member.role_changed",
        actor_id=payload.actor_id,
        target_type="user",
        target_id=payload.member_id,
        conversation_id=payload.conversation_id,
        detail={"role": payload.role},
    )


async def _on_message_recalled(event: DomainEvent) -> None:
    payload = event.payload
    if not isinstance(payload, MessageRecalledPayload):
        return
    await record_audit(
        action="message.recalled",
        actor_id=payload.sender_id,
        target_type="message",
        target_id=payload.message_id,
        conversation_id=payload.conversation_id,
    )


def register_audit_handlers(bus: EventBus | None = None) -> None:
    target = bus or get_event_bus()
    target.subscribe(EVENT_MEMBER_REMOVED, _on_member_removed)
    target.subscribe(EVENT_MEMBER_ROLE_CHANGED, _on_member_role_changed)
    target.subscribe(EVENT_MESSAGE_RECALLED, _on_message_recalled)


def unregister_audit_handlers(bus: EventBus | None = None) -> None:
    target = bus or get_event_bus()
    target.unsubscribe(EVENT_MEMBER_REMOVED, _on_member_removed)
    target.unsubscribe(EVENT_MEMBER_ROLE_CHANGED, _on_member_role_changed)
    target.unsubscribe(EVENT_MESSAGE_RECALLED, _on_message_recalled)


__all__ = ["register_audit_handlers", "unregister_audit_handlers"]
