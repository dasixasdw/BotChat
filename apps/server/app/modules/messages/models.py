"""消息域 ORM 模型。

核心不变量：
- 同一会话 seq 连续唯一（由 conversations.last_seq 事务内分配）；
- 同一发送者的 client_msg_id 幂等（唯一部分索引兜底并发）；
- 消息正文不可变，编辑/撤回用 status + edited_at 表达。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, JSONType, UTCDateTime


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (
        UniqueConstraint("conversation_id", "seq", name="uq_messages_conversation_id_seq"),
        Index("ix_messages_conversation_id_seq", "conversation_id", "seq"),
        Index(
            "uq_messages_sender_client_msg",
            "sender_type",
            "sender_id",
            "client_msg_id",
            unique=True,
            postgresql_where=text("client_msg_id IS NOT NULL"),
            sqlite_where=text("client_msg_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(
            "conversations.id",
            ondelete="CASCADE",
            name="fk_messages_conversation_id_conversations",
        ),
        nullable=False,
    )
    seq: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sender_type: Mapped[str] = mapped_column(String(16), nullable=False)
    sender_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    #: 发送时的身份快照（用户 display_name / Bot name），渲染历史消息与同步时直接使用，
    #: 不随发送者后续改名/换头像而变（隐私边界同 content：只存展示信息，不存明文正文）。
    sender_display_name: Mapped[str] = mapped_column(
        String(64), nullable=False, default="", server_default=""
    )
    sender_avatar_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[dict[str, object]] = mapped_column(JSONType, nullable=False)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="active", server_default="active"
    )
    client_msg_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reply_to_message_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(
            "messages.id",
            ondelete="SET NULL",
            name="fk_messages_reply_to_message_id_messages",
        ),
        nullable=True,
    )
    meta: Mapped[dict[str, object]] = mapped_column(
        "metadata", JSONType, nullable=False, default=dict, server_default="{}"
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, server_default=func.now()
    )
    edited_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
