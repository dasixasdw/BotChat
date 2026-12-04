"""E2EE 信封 v2 单元测试 + TypeScript ↔ Python 跨语言互操作向量验证。

互操作向量文件由双方实现各产出一半并提交到 `contracts/e2ee-interop-vectors.json`：
- `ts_to_py`：TypeScript 加密 → 本测试解密（验证 Python 解密兼容 TS）；
- `py_to_ts`：Python 加密 → `packages/crypto/src/interop.test.ts` 解密（验证 TS 解密兼容 Python）。
"""

from __future__ import annotations

import base64
import json
from pathlib import Path

import pytest

from app.core.e2ee import (
    E2eeError,
    EncryptRecipient,
    algorithm_for_kem,
    create_identity,
    decrypt_message,
    encrypt_message,
    parse_public_key_bundle,
)

_REPO_ROOT = Path(__file__).resolve().parents[4]
_VECTORS_PATH = _REPO_ROOT / "contracts" / "e2ee-interop-vectors.json"

_KEM_IDS = ["ml-kem-768", "ml-kem-1024"]


@pytest.mark.parametrize("kem_id", _KEM_IDS)
def test_roundtrip_within_python(kem_id: str) -> None:
    alice = create_identity([kem_id])
    bob = create_identity([kem_id])
    envelope = encrypt_message(
        "hello e2ee",
        [
            EncryptRecipient("alice", alice.public_key_bundle),
            EncryptRecipient("bob", bob.public_key_bundle),
        ],
        kem_id,
    )
    assert envelope["v"] == 2
    assert envelope["alg"] == algorithm_for_kem(kem_id)
    assert set(envelope["keys"]) == {"alice", "bob"}
    assert decrypt_message(envelope, "alice", alice.secret_keys) == "hello e2ee"
    assert decrypt_message(envelope, "bob", bob.secret_keys) == "hello e2ee"


@pytest.mark.parametrize("kem_id", _KEM_IDS)
def test_envelope_format_and_sizes(kem_id: str) -> None:
    identity = create_identity([kem_id])
    bundle = parse_public_key_bundle(identity.public_key_bundle)
    assert set(bundle) == {kem_id}
    envelope = encrypt_message("x", [EncryptRecipient("r", identity.public_key_bundle)], kem_id)
    # 正文密文 = 1 字节明文 + 16 字节 GCM tag
    assert len(base64.b64decode(envelope["body"]["ct"])) == 1 + 16
    assert set(envelope["keys"]) == {"r"}
    assert {"kem_ct", "iv", "ct"} <= set(envelope["keys"]["r"])


def test_rejects_ml_kem_512() -> None:
    with pytest.raises(E2eeError, match="不支持的 KEM 算法"):
        algorithm_for_kem("ml-kem-512")
    with pytest.raises(E2eeError, match="不支持的 KEM 算法"):
        create_identity(["ml-kem-512"])


@pytest.mark.parametrize("kem_id", _KEM_IDS)
def test_tamper_and_missing_key(kem_id: str) -> None:
    alice = create_identity([kem_id])
    bob = create_identity([kem_id])
    envelope = encrypt_message(
        "secret",
        [
            EncryptRecipient("alice", alice.public_key_bundle),
            EncryptRecipient("bob", bob.public_key_bundle),
        ],
        kem_id,
    )

    body_ct = bytearray(base64.b64decode(envelope["body"]["ct"]))
    body_ct[0] ^= 0xFF
    tampered = {
        **envelope,
        "body": {**envelope["body"], "ct": base64.b64encode(bytes(body_ct)).decode("ascii")},
    }
    with pytest.raises(E2eeError, match="认证失败"):
        decrypt_message(tampered, "bob", bob.secret_keys)

    with pytest.raises(E2eeError, match="没有当前用户的密钥"):
        decrypt_message(envelope, "mallory", bob.secret_keys)

    with pytest.raises(E2eeError, match="不支持的加密算法"):
        decrypt_message(
            {**envelope, "alg": "UNKNOWN+HKDF-SHA256+AES-256-GCM"},
            "bob",
            bob.secret_keys,
        )


_VECTORS = json.loads(_VECTORS_PATH.read_text(encoding="utf-8"))
_RECIPIENT_ID = _VECTORS["recipient_id"]
_VECTOR_LIST = _VECTORS["vectors"]


@pytest.mark.parametrize("vector", _VECTOR_LIST, ids=[v["kem_id"] for v in _VECTOR_LIST])
def test_interop_ts_to_py(vector: dict) -> None:
    """TypeScript 加密 → Python 解密（跨语言互操作，覆盖 ML-KEM-768/1024）。"""
    ts_to_py = vector["ts_to_py"]
    plaintext = decrypt_message(
        ts_to_py["envelope"],
        _RECIPIENT_ID,
        {vector["kem_id"]: ts_to_py["seed"]},
    )
    assert plaintext == ts_to_py["plaintext"]
