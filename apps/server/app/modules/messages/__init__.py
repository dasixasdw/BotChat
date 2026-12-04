"""消息模块（M1-MSG）。

对外暴露：Message 模型、MessageService、对外 schema 与领域事件名。
其他模块请从本文件导入，不要直接引用子模块（架构守卫测试会拦）。
"""

from app.modules.messages.events import (
    EVENT_MESSAGE_CREATED,
    EVENT_MESSAGE_READ,
    EVENT_MESSAGE_RECALLED,
    MessageCreatedPayload,
    MessageReadPayload,
    MessageRecalledPayload,
)
from app.modules.messages.models import Message
from app.modules.messages.repository import MessageRepository
from app.modules.messages.schemas import (
    CipherEnvelope,
    Mention,
    MessageOut,
    MessagePageOut,
    MessageSendRequest,
)
from app.modules.messages.service import MessageService, SendOutcome

__all__ = [
    "EVENT_MESSAGE_CREATED",
    "EVENT_MESSAGE_READ",
    "EVENT_MESSAGE_RECALLED",
    "CipherEnvelope",
    "Mention",
    "Message",
    "MessageCreatedPayload",
    "MessageOut",
    "MessagePageOut",
    "MessageReadPayload",
    "MessageRecalledPayload",
    "MessageRepository",
    "MessageSendRequest",
    "MessageService",
    "SendOutcome",
]
