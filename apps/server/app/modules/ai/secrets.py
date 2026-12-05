"""AI run 临时敏感数据加密。

队列执行期间只需要短暂保存用户解密的上下文和 SK。这里使用 AES-256-GCM
加密后落库，并在运行进入终态后立即清空两个密文字段。
"""

from __future__ import annotations

import base64
import json
import os
from typing import Any

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core.config import Settings


class AISecretBox:
    def __init__(self, settings: Settings) -> None:
        configured = (
            settings.ai_run_encryption_key.get_secret_value()
            if settings.ai_run_encryption_key is not None
            else settings.jwt_secret
        )
        self._key = HKDF(
            algorithm=hashes.SHA256(),
            length=32,
            salt=b"robochat-ai-run-v1",
            info=b"ai-run-sensitive-payload",
        ).derive(configured.encode("utf-8"))

    def encrypt_text(self, value: str) -> str:
        nonce = os.urandom(12)
        ciphertext = AESGCM(self._key).encrypt(nonce, value.encode("utf-8"), None)
        return base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")

    def decrypt_text(self, value: str) -> str:
        raw = base64.urlsafe_b64decode(value.encode("ascii"))
        if len(raw) < 13:
            raise ValueError("AI run 密文格式不合法")
        return AESGCM(self._key).decrypt(raw[:12], raw[12:], None).decode("utf-8")

    def encrypt_json(self, value: dict[str, Any]) -> str:
        return self.encrypt_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")))

    def decrypt_json(self, value: str) -> dict[str, Any]:
        parsed = json.loads(self.decrypt_text(value))
        if not isinstance(parsed, dict):
            raise ValueError("AI run 明文 payload 必须是对象")
        return parsed
