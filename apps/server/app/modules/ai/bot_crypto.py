"""服务端 Bot 的 E2EE 适配接口。

背景
----
用户 AI 运行（M2-AI）的定稿流程是：服务端只产出**明文**回复，由触发者的客户端
加密成 `CipherEnvelope` 后调用 `POST /ai/runs/{id}/finalize` 一次性定稿
（服务端在密码学上无法读取/生成会话密文）。

Bot 运行不同：Bot 是服务端主体，没有「用户客户端」替它定稿。要让 Bot 真正参与
E2EE 会话，服务端需要两件事：

1. **解密上下文**：把会话里最近的密文消息解开，喂给 Provider；
2. **加密回复**：把 Provider 输出的明文加密成会话信封（按成员公钥逐人包裹）。

这两件事都必须用 **Bot 自己的密钥**（Bot 作为 `principal_type="bot"` 的主体持有
一对密钥），而不是用户密钥。密钥托管属于 M2-BOT 的职责，因此本模块只定义
**端口（Protocol）** 和默认实现：

- `NullBotCrypto`：默认实现，两个方法都返回 `None`，表示「服务端没有 Bot 密钥」；
- `CallbackBotCrypto`：由 M2-BOT（或测试）注入回调的适配器；
- `set_bot_crypto()` / `get_bot_crypto()`：进程内注册表，Worker 通过它取适配器。

与客户端定稿流程的关系
----------------------
- 未注册适配器（或适配器返回 None）→ 运行停在 `awaiting_finalize`，
  仍然走**现有客户端定稿**接口，行为与用户运行完全一致；
- 注册了适配器且能加密 → Worker 在流式结束后**服务端自动定稿**，
  消息 sender 是真实 Bot principal，运行直接进入 `completed`；
  同时保留 `ai.finalize_required` 之外的 `ai.finalized` 事件供客户端渲染。
"""

from __future__ import annotations

import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol

from app.modules.ai.schemas import AIRunMessage
from app.modules.messages import CipherEnvelope


@dataclass(frozen=True, slots=True)
class BotContextItem:
    """一条待解密的会话消息（服务端只持有密文信封）。"""

    message_id: uuid.UUID
    sender_type: str
    sender_id: uuid.UUID
    kind: str
    envelope: dict[str, object]
    created_at: datetime


class BotCryptoPort(Protocol):
    """Bot 侧 E2EE 能力端口（由 M2-BOT 提供实现）。"""

    async def decrypt_context(
        self,
        *,
        bot_id: uuid.UUID,
        conversation_id: uuid.UUID,
        items: Sequence[BotContextItem],
    ) -> list[AIRunMessage] | None:
        """解密密文上下文并按时间正序返回明文消息。

        返回 `None` 表示「无法解密」（没有密钥/格式不支持）：
        Worker 会以 `BOT_CONTEXT_UNAVAILABLE` 结束运行，而不是把密文喂给模型。
        """
        ...

    async def encrypt_reply(
        self,
        *,
        bot_id: uuid.UUID,
        conversation_id: uuid.UUID,
        plaintext: str,
    ) -> CipherEnvelope | None:
        """把 Bot 的明文回复加密成会话信封（按成员公钥逐人包裹）。

        返回 `None` 表示「服务端无法加密」：运行停在 `awaiting_finalize`，
        交回现有客户端定稿流程。
        """
        ...


class NullBotCrypto:
    """默认实现：服务端没有 Bot 密钥，一切交回客户端定稿。"""

    async def decrypt_context(
        self,
        *,
        bot_id: uuid.UUID,
        conversation_id: uuid.UUID,
        items: Sequence[BotContextItem],
    ) -> list[AIRunMessage] | None:
        return None

    async def encrypt_reply(
        self,
        *,
        bot_id: uuid.UUID,
        conversation_id: uuid.UUID,
        plaintext: str,
    ) -> CipherEnvelope | None:
        return None


DecryptCallback = Callable[
    [uuid.UUID, uuid.UUID, Sequence[BotContextItem]],
    "list[AIRunMessage] | None",
]
EncryptCallback = Callable[[uuid.UUID, uuid.UUID, str], "CipherEnvelope | None"]


class CallbackBotCrypto:
    """用回调实现的适配器：给 M2-BOT 与测试注入具体密钥实现。

    回调可以是同步或异步函数；异常向上抛出，由 Worker 记录并降级为客户端定稿。
    """

    def __init__(
        self,
        *,
        decrypt: DecryptCallback | None = None,
        encrypt: EncryptCallback | None = None,
    ) -> None:
        self._decrypt = decrypt
        self._encrypt = encrypt

    async def decrypt_context(
        self,
        *,
        bot_id: uuid.UUID,
        conversation_id: uuid.UUID,
        items: Sequence[BotContextItem],
    ) -> list[AIRunMessage] | None:
        if self._decrypt is None:
            return None
        result = self._decrypt(bot_id, conversation_id, items)
        if hasattr(result, "__await__"):
            return await result  # type: ignore[misc]
        return result

    async def encrypt_reply(
        self,
        *,
        bot_id: uuid.UUID,
        conversation_id: uuid.UUID,
        plaintext: str,
    ) -> CipherEnvelope | None:
        if self._encrypt is None:
            return None
        result = self._encrypt(bot_id, conversation_id, plaintext)
        if hasattr(result, "__await__"):
            return await result  # type: ignore[misc]
        return result


_registry: BotCryptoPort = NullBotCrypto()


def set_bot_crypto(port: BotCryptoPort) -> None:
    """注册 Bot 加密适配器（M2-BOT 启动时调用）。"""
    global _registry
    _registry = port


def get_bot_crypto() -> BotCryptoPort:
    return _registry


def reset_bot_crypto() -> None:
    """恢复默认实现（测试用）。"""
    global _registry
    _registry = NullBotCrypto()


BotActorRole = Literal["bot"]

__all__ = [
    "BotContextItem",
    "BotCryptoPort",
    "CallbackBotCrypto",
    "NullBotCrypto",
    "get_bot_crypto",
    "reset_bot_crypto",
    "set_bot_crypto",
]
