"""用量域 ORM 模型（M3-USAGE）：一次 AI 调用的 token 计量记录。

维度：**用户**（计费归属，必填）、**Bot**、**会话**、**运行**（run_id）都可为空。
`bot_id` / `run_id` 暂不加外键：`bots` 与 `ai_runs` 表属于 M2，先按可空 UUID 存，
等 M2 落表后再补 FK（避免为了未来表结构阻塞本次计量）。

隐私：只记 token 数值与 provider/model 标识，不存任何消息正文（正文是客户端密文，
服务端本来也没有明文）。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, ForeignKey, Index, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UTCDateTime


class UsageRecord(Base):
    __tablename__ = "usage_records"
    __table_args__ = (
        Index("ix_usage_records_user_created", "user_id", "created_at"),
        Index("ix_usage_records_conversation_created", "conversation_id", "created_at"),
        Index("ix_usage_records_bot_created", "bot_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    #: 计费归属用户
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE", name="fk_usage_records_user_id_users"),
        nullable=False,
    )
    #: 触发本次调用的 Bot（M2 落表后补外键）
    bot_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    #: 所属会话（会话删除后保留计量记录，只把引用置空）
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(
            "conversations.id",
            ondelete="SET NULL",
            name="fk_usage_records_conversation_id_conversations",
        ),
        nullable=True,
    )
    #: AI 运行 ID（M2 `ai_runs` 落表后补外键）
    run_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    #: 供应商 / 模型标识（仅用于统计，不含请求内容）
    provider: Mapped[str] = mapped_column(String(64), nullable=False, default="", server_default="")
    model: Mapped[str] = mapped_column(String(128), nullable=False, default="", server_default="")
    prompt_tokens: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    completion_tokens: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    total_tokens: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, server_default=func.now()
    )
