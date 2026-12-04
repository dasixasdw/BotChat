"""BotKeyService 单元测试：AES-256-GCM 加密 seed + AAD 绑定 + 安全失败。"""

from __future__ import annotations

import base64
import uuid

import pytest

from app.core.config import Settings
from app.modules.bots.key_service import BotKeyError, BotKeyService

_MASTER_KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
_BOT_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")
_OTHER_BOT = uuid.UUID("00000000-0000-0000-0000-000000000002")


def _settings(master_key: str | None) -> Settings:
    return Settings(_env_file=None, bot_master_key=master_key)


def test_encrypt_decrypt_roundtrip_and_no_plaintext_leak() -> None:
    service = BotKeyService(_settings(_MASTER_KEY))
    seed = base64.b64encode(b"0" * 64).decode("ascii")
    encrypted = service.encrypt_seed(seed, bot_id=_BOT_ID, version=1, kem_id="ml-kem-768")
    assert seed not in encrypted  # 密文不含明文 seed
    assert service.decrypt_seed(encrypted, bot_id=_BOT_ID, version=1, kem_id="ml-kem-768") == seed


def test_aad_binding_prevents_cross_use() -> None:
    service = BotKeyService(_settings(_MASTER_KEY))
    seed = base64.b64encode(b"1" * 64).decode("ascii")
    encrypted = service.encrypt_seed(seed, bot_id=_BOT_ID, version=1, kem_id="ml-kem-768")
    # 换 bot / 版本 / kem，AAD 不匹配，解密必须失败
    with pytest.raises(BotKeyError):
        service.decrypt_seed(encrypted, bot_id=_OTHER_BOT, version=1, kem_id="ml-kem-768")
    with pytest.raises(BotKeyError):
        service.decrypt_seed(encrypted, bot_id=_BOT_ID, version=2, kem_id="ml-kem-768")
    with pytest.raises(BotKeyError):
        service.decrypt_seed(encrypted, bot_id=_BOT_ID, version=1, kem_id="ml-kem-1024")


def test_missing_master_key_fails_safely() -> None:
    service = BotKeyService(_settings(None))
    with pytest.raises(BotKeyError, match="BOT_MASTER_KEY"):
        service.encrypt_seed("x", bot_id=_BOT_ID, version=1, kem_id="ml-kem-768")
    with pytest.raises(BotKeyError, match="BOT_MASTER_KEY"):
        service.decrypt_seed("x", bot_id=_BOT_ID, version=1, kem_id="ml-kem-768")
