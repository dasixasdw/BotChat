"""Bot 私钥 seed 的加密存储（服务端主密钥 AES-256-GCM）。

私钥 seed 永不落明文：用随机 12 字节 nonce + AES-256-GCM，AAD 绑定
``robochat/bot-key/v1|{bot_id}|{version}|{kem_id}``，防止密文在不同 Bot / 版本 /
算法之间被重放。seed 以 base64 字符串形式进出（与 `app.core.e2ee` 的
`secret_keys` 表示一致）。

缺少主密钥（`BOT_MASTER_KEY` 未配置）时，加解密会在**使用时**安全失败，而不是在
构造时崩溃——这样「列出/读取 Bot」仍可用，只有创建/轮换/解密私钥被拒绝。
"""

from __future__ import annotations

import base64
import os
import uuid
from typing import Final

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import Settings

_AAD_CONTEXT: Final = "robochat/bot-key/v1"
_IV_LEN: Final = 12


class BotKeyError(Exception):
    """Bot 密钥托管错误（主密钥缺失 / 解密失败）。"""


class BotKeyService:
    def __init__(self, settings: Settings) -> None:
        #: 32 字节主密钥；未配置时为 None，使用方在加解密时安全失败
        self._master_key = settings.bot_master_key_bytes

    def encrypt_seed(self, seed: str, *, bot_id: uuid.UUID, version: int, kem_id: str) -> str:
        """加密一个 base64 seed 字符串，返回 base64(nonce || ciphertext)。"""
        master_key = self._require_master_key()
        nonce = os.urandom(_IV_LEN)
        ciphertext = AESGCM(master_key).encrypt(
            nonce, seed.encode("utf-8"), self._aad(bot_id, version, kem_id)
        )
        return base64.b64encode(nonce + ciphertext).decode("ascii")

    def decrypt_seed(self, encrypted: str, *, bot_id: uuid.UUID, version: int, kem_id: str) -> str:
        """解密并返回 base64 seed 字符串；主密钥或 AAD 不匹配时安全失败。"""
        master_key = self._require_master_key()
        raw = base64.b64decode(encrypted)
        nonce, ciphertext = raw[:_IV_LEN], raw[_IV_LEN:]
        try:
            seed = AESGCM(master_key).decrypt(nonce, ciphertext, self._aad(bot_id, version, kem_id))
        except InvalidTag as exc:
            raise BotKeyError("Bot 私钥解密失败（主密钥或 AAD 不匹配）") from exc
        return seed.decode("utf-8")

    def _require_master_key(self) -> bytes:
        if self._master_key is None:
            raise BotKeyError("缺少 BOT_MASTER_KEY，无法托管/解密 Bot 私钥")
        return self._master_key

    @staticmethod
    def _aad(bot_id: uuid.UUID, version: int, kem_id: str) -> bytes:
        return f"{_AAD_CONTEXT}|{bot_id}|{version}|{kem_id}".encode()


__all__ = ["BotKeyError", "BotKeyService"]
