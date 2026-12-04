"""AI 对话接口数据结构（参与 OpenAPI 契约导出）。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.modules.messages import CipherEnvelope


class AIMessage(BaseModel):
    """OpenAI-compatible Chat Completions 消息。"""

    role: Literal["system", "user", "assistant"] = Field(description="消息角色")
    content: str = Field(min_length=1, max_length=32_000, description="消息正文")


class AIChatRequest(BaseModel):
    """AI 对话请求。API Key 通过请求头传递，不进入请求体。"""

    messages: list[AIMessage] = Field(min_length=1, max_length=200)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    temperature: float | None = Field(default=None, ge=0, le=2)
    stream: bool = False


class AIConfigOut(BaseModel):
    """前端可展示的非敏感 AI 配置。"""

    base_url: str
    default_model: str


class AIUsageOut(BaseModel):
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


class AIChatOut(BaseModel):
    """非流式 AI 回复。"""

    id: str | None = None
    model: str
    content: str
    finish_reason: str | None = None
    usage: AIUsageOut | None = None


class AIRunMessage(BaseModel):
    """客户端从本地解密历史中提供的消息。"""

    role: Literal["system", "user", "assistant", "bot"]
    content: str = Field(min_length=1, max_length=32_000)


class AIRunCreateRequest(BaseModel):
    """启动一次会话内 AI 运行。"""

    messages: list[AIRunMessage] = Field(min_length=1, max_length=200)
    system_prompt: str | None = Field(default=None, max_length=16_000)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    temperature: float | None = Field(default=None, ge=0, le=2)
    provider: Literal["openai-compatible", "ollama"] | None = None
    trigger_message_id: uuid.UUID | None = None


class BotRunCreateRequest(BaseModel):
    """Bot 专用 Run 创建请求（内部入口；不依赖真实 User / 用户 SK）。"""

    conversation_id: uuid.UUID
    bot_id: uuid.UUID
    bot_name: str = Field(default="Bot", min_length=1, max_length=64)
    provider: Literal["openai-compatible", "ollama"] | None = None
    model: str | None = Field(default=None, min_length=1, max_length=128)
    system_prompt: str | None = Field(default=None, max_length=16_000)
    temperature: float | None = Field(default=None, ge=0, le=2)
    messages: list[AIRunMessage] | None = Field(
        default=None,
        description="可选：调用方已解密的上下文；不传则由 Bot 加密适配器解密会话密文",
    )
    context_limit: int = Field(default=20, ge=1, le=100)
    trigger_message_id: uuid.UUID | None = None


class AIRunFinalizeRequest(BaseModel):
    """客户端加密后的 AI 正文，用于一次性定稿为正式消息。"""

    client_msg_id: str = Field(min_length=8, max_length=64)
    content: CipherEnvelope


class AIRunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    conversation_id: uuid.UUID
    user_id: uuid.UUID | None = None
    actor_type: str = "user"
    bot_id: uuid.UUID | None = None
    bot_name: str | None = None
    trigger_message_id: uuid.UUID | None = None
    message_id: uuid.UUID | None = None
    provider: str
    model: str
    status: str
    draft_id: str
    attempt: int
    max_attempts: int
    context_messages: int
    context_chars: int
    first_token_ms: int | None = None
    elapsed_ms: int | None = None
    tokens_in: int | None = None
    tokens_out: int | None = None
    error_code: str | None = None
    error_message: str | None = None
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None


class AIRunListOut(BaseModel):
    items: list[AIRunOut]
    total: int
