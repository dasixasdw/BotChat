"""AI 流式运行领域事件。"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.modules.ai.principal import AI_PRINCIPAL_ID, AI_PRINCIPAL_NAME

EVENT_AI_DELTA = "ai.delta"
EVENT_AI_FINALIZE_REQUIRED = "ai.finalize_required"
EVENT_AI_FAILED = "ai.failed"
EVENT_AI_FINALIZED = "ai.finalized"


class AIDeltaPayload(BaseModel):
    run_id: uuid.UUID
    conversation_id: uuid.UUID
    draft_id: str
    bot_id: uuid.UUID
    index: int = Field(ge=0)
    chunk: str
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)


class AIFinalizeRequiredPayload(BaseModel):
    run_id: uuid.UUID
    conversation_id: uuid.UUID
    draft_id: str
    provider: str
    model: str
    content: str
    interrupted: bool = False
    actor_type: str = "user"
    bot_id: uuid.UUID | None = None
    bot_name: str | None = None
    can_auto_finalize: bool = Field(
        default=False,
        description="服务端是否具备 Bot 加密能力（为真时客户端可不参与定稿）",
    )
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)


class AIFailedPayload(BaseModel):
    run_id: uuid.UUID
    conversation_id: uuid.UUID
    draft_id: str
    error_code: str
    error_message: str
    retryable: bool = False
    partial: str | None = None
    attempt: int = 0
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)


class AIFinalizedPayload(BaseModel):
    run_id: uuid.UUID
    conversation_id: uuid.UUID
    draft_id: str
    message_id: uuid.UUID
    seq: int
    content: dict[str, object]
    status: str
    created_at: datetime
    ai: dict[str, object]
    sender_type: str = "system"
    sender_id: uuid.UUID = AI_PRINCIPAL_ID
    sender_display_name: str = AI_PRINCIPAL_NAME
    recipient_ids: list[uuid.UUID] = Field(default_factory=list)
