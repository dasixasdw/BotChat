"""AI 上下文预算与敏感数据临时加密测试。"""

from __future__ import annotations

from app.core.config import Settings
from app.modules.ai.context import AIContextBuilder
from app.modules.ai.schemas import AIRunCreateRequest
from app.modules.ai.secrets import AISecretBox


def _settings(*, max_chars: int = 32_000) -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        database_url="sqlite+aiosqlite:///:memory:",
        redis_url=None,
        jwt_secret="test-secret-0123456789-0123456789-abcdef",
        ai_context_max_messages=4,
        ai_context_max_chars=max_chars,
        ai_worker_enabled=False,
    )


def test_context_builder_keeps_system_and_latest_messages() -> None:
    builder = AIContextBuilder(_settings(max_chars=1300))
    earliest = "a" * 600
    middle = "b" * 600
    current = "c" * 600
    request, count, chars = builder.build(
        AIRunCreateRequest(
            system_prompt="规则",
            messages=[
                {"role": "user", "content": earliest},
                {"role": "assistant", "content": middle},
                {"role": "user", "content": current},
            ],
        )
    )

    assert [message.role for message in request.messages] == ["system", "assistant", "user"]
    assert [message.content for message in request.messages] == ["规则", middle, current]
    assert count == 3
    assert chars == 1202


def test_context_builder_rejects_missing_current_user_message() -> None:
    builder = AIContextBuilder(_settings())
    payload = AIRunCreateRequest(
        messages=[{"role": "assistant", "content": "只有回复"}],
    )
    try:
        builder.build(payload)
    except Exception as exc:
        assert getattr(exc, "code", None) == "VALIDATION_ERROR"
    else:  # pragma: no cover
        raise AssertionError("缺少 user 消息应被拒绝")


def test_secret_box_roundtrip_does_not_contain_plaintext() -> None:
    box = AISecretBox(_settings())
    encrypted = box.encrypt_json({"api_key": "sk-secret", "messages": ["hello"]})

    assert "sk-secret" not in encrypted
    assert "hello" not in encrypted
    assert box.decrypt_json(encrypted) == {
        "api_key": "sk-secret",
        "messages": ["hello"],
    }
