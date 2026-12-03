"""领域事件 → WS 推送桥。

为什么用事件总线而不是在网关里直接推送
--------------------------------------
消息既可能从 WS 发（在线聊天），也可能从 REST 发（补发、Bot、离线任务）。
messages 模块在入库后统一发布 `message.created` / `message.read` 领域事件，
realtime 订阅后下发——于是：

- realtime 只依赖 messages 的**公开事件契约**，不碰其内部实现（架构守卫通过）；
- REST 与 WS 两条链路的在线推送行为天然一致；
- 以后接 Redis pub/sub 做多实例，只换 EventBus 实现，这里不用改。

约束：领域事件回调里**不查库**。载荷已带齐渲染所需字段
（发送者展示信息、接收者列表），避免在已提交的事务回调里再开事务。
"""

from __future__ import annotations

import structlog

from app.core.events import DomainEvent, get_event_bus
from app.modules.messages import (
    EVENT_MESSAGE_CREATED,
    EVENT_MESSAGE_READ,
    MessageCreatedPayload,
    MessageReadPayload,
)
from app.modules.realtime.manager import get_connection_manager
from app.modules.realtime.protocol import (
    build_message_object,
    dump,
    message_created_event,
    notification_unread_event,
    receipt_read_event,
)

logger = structlog.get_logger(__name__)


async def _on_message_created(event: DomainEvent) -> None:
    """新消息 → 投递给会话内其他成员。

    发送者当前连接只接收 `message.ack`（这里不重复投递）；单端登录策略下发送者没有其他在线端，
    多端策略（M3）再决定是否向发送者的其他连接补发。
    """
    payload = event.payload
    if not isinstance(payload, MessageCreatedPayload):
        return

    message = build_message_object(
        message_id=payload.message_id,
        conversation_id=payload.conversation_id,
        seq=payload.seq,
        created_at=payload.created_at,
        sender_type=payload.sender_type,
        sender_id=payload.sender_id,
        display_name=payload.sender_display_name,
        avatar_url=payload.sender_avatar_url,
        content=payload.content,
        client_msg_id=payload.client_msg_id,
        reply_to_message_id=payload.reply_to_message_id,
    )
    delivered = await get_connection_manager().send_to_users(
        payload.recipient_ids, dump(message_created_event(message))
    )
    logger.info(
        "ws_message_created_delivered",
        conversation_id=str(payload.conversation_id),
        message_id=str(payload.message_id),
        seq=payload.seq,
        recipients=len(payload.recipient_ids),
        delivered=delivered,
    )

    # 未读数变化（M3-NOTIFY）：只发给本条消息的接收者；免打扰会话只更新角标、不弹通知，
    # 所以这里按 recipient_muted 过滤。未读数已随事件算好，无需查库。
    muted_recipients = set(payload.recipient_muted)
    for member_id in payload.recipient_ids:
        if member_id in muted_recipients:
            continue
        unread = payload.recipient_unread.get(str(member_id))
        if unread is None or unread <= 0:
            continue
        await get_connection_manager().send_to_user(
            member_id,
            dump(notification_unread_event(conversation_id=payload.conversation_id, unread=unread)),
        )


async def _on_message_read(event: DomainEvent) -> None:
    """已读游标前进 → 广播 `receipt.read` 给其他成员。"""
    payload = event.payload
    if not isinstance(payload, MessageReadPayload):
        return

    payload_data = dump(
        receipt_read_event(
            conversation_id=payload.conversation_id,
            user_id=payload.user_id,
            last_read_seq=payload.last_read_seq,
        )
    )
    delivered = await get_connection_manager().send_to_users(payload.recipient_ids, payload_data)
    logger.info(
        "ws_receipt_read_delivered",
        conversation_id=str(payload.conversation_id),
        user_id=str(payload.user_id),
        last_read_seq=payload.last_read_seq,
        delivered=delivered,
    )


def register_event_handlers() -> None:
    """应用启动时调用；`create_app` 会先 reset_event_bus，避免重复订阅。"""
    bus = get_event_bus()
    bus.subscribe(EVENT_MESSAGE_CREATED, _on_message_created)
    bus.subscribe(EVENT_MESSAGE_READ, _on_message_read)


def unregister_event_handlers() -> None:
    bus = get_event_bus()
    bus.unsubscribe(EVENT_MESSAGE_CREATED, _on_message_created)
    bus.unsubscribe(EVENT_MESSAGE_READ, _on_message_read)


__all__ = ["register_event_handlers", "unregister_event_handlers"]
