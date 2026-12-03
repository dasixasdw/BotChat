"""会话上下文组装与预算裁剪。"""

from __future__ import annotations

from app.core.config import Settings
from app.core.errors import AppError, ErrorCode
from app.modules.ai.schemas import AIChatRequest, AIMessage, AIRunCreateRequest

_ROLE_MAP = {
    "system": "system",
    "user": "user",
    "assistant": "assistant",
    "bot": "assistant",
}


class AIContextBuilder:
    """组装 System Prompt + 最近消息，并按消息数/字符预算裁剪。

    消息由客户端从已解密历史中提供，服务端不读取 E2EE 密文。
    这里用字符预算做保守裁剪；Provider 若仍返回上下文超限，会归一化为
    CONTEXT_TOO_LONG，由上层记录为不可自动重试错误。
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def build(self, payload: AIRunCreateRequest) -> tuple[AIChatRequest, int, int]:
        candidates: list[AIMessage] = []
        system_prompt = (payload.system_prompt or "").strip()
        if system_prompt:
            candidates.append(AIMessage(role="system", content=system_prompt))

        for raw in payload.messages:
            role = _ROLE_MAP.get(raw.role)
            content = raw.content.strip()
            if role is None or not content:
                continue
            candidates.append(AIMessage(role=role, content=content))

        if not candidates or candidates[-1].role != "user":
            raise AppError(
                ErrorCode.VALIDATION_ERROR,
                "AI 运行的最后一条消息必须是 user",
                status_code=422,
            )

        # 从最新消息向前保留，System Prompt 始终优先占用预算。
        system = candidates[0] if candidates[0].role == "system" else None
        conversation = candidates[1:] if system is not None else candidates
        selected_reversed: list[AIMessage] = []
        used_chars = len(system.content) if system is not None else 0
        for message in reversed(conversation):
            cost = len(message.content)
            if len(selected_reversed) >= self._settings.ai_context_max_messages - (
                1 if system is not None else 0
            ):
                break
            if selected_reversed and used_chars + cost > self._settings.ai_context_max_chars:
                break
            selected_reversed.append(message)
            used_chars += cost

        selected = list(reversed(selected_reversed))
        if not selected or selected[-1].role != "user":
            raise AppError(
                ErrorCode.CONTEXT_TOO_LONG,
                "上下文预算不足，无法包含当前用户消息",
                status_code=422,
            )
        messages = ([system] if system is not None else []) + selected
        request = AIChatRequest(
            messages=messages,
            model=payload.model,
            temperature=payload.temperature,
            stream=True,
        )
        return request, len(messages), used_chars
