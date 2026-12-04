"""会话模块（M1-CONV）。

对外只暴露本文件导出的名字；其他模块请 `from app.modules.conversations import ...`，
不要直接 import 本包的 models/repository/service 子模块（架构守卫测试会拦）。
"""

from app.modules.conversations.events import (
    EVENT_CONVERSATION_UPDATED,
    EVENT_MEMBER_JOINED,
    EVENT_MEMBER_LEFT,
    EVENT_MEMBER_REMOVED,
    EVENT_MEMBER_ROLE_CHANGED,
    ConversationUpdatedPayload,
    MemberJoinedPayload,
    MemberLeftPayload,
    MemberRemovedPayload,
    MemberRoleChangedPayload,
)
from app.modules.conversations.models import Conversation, ConversationMember
from app.modules.conversations.repository import ConversationRepository
from app.modules.conversations.schemas import (
    ConversationCreateRequest,
    ConversationListOut,
    ConversationOut,
    ConversationUpdateRequest,
    MemberOut,
    ReadStateOut,
)
from app.modules.conversations.service import ConversationService

__all__ = [
    "EVENT_CONVERSATION_UPDATED",
    "EVENT_MEMBER_JOINED",
    "EVENT_MEMBER_LEFT",
    "EVENT_MEMBER_REMOVED",
    "EVENT_MEMBER_ROLE_CHANGED",
    "Conversation",
    "ConversationCreateRequest",
    "ConversationListOut",
    "ConversationMember",
    "ConversationOut",
    "ConversationRepository",
    "ConversationService",
    "ConversationUpdateRequest",
    "ConversationUpdatedPayload",
    "MemberJoinedPayload",
    "MemberLeftPayload",
    "MemberOut",
    "MemberRemovedPayload",
    "MemberRoleChangedPayload",
    "ReadStateOut",
]
