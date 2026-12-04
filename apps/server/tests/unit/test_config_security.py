"""M2-AI-7：AI Provider HTTPS 强制与生产密钥要求。"""

from __future__ import annotations

import pytest

from app.core.config import Settings


def _settings(**overrides: object) -> Settings:
    base: dict[str, object] = {
        "_env_file": None,
        "environment": "test",
        "database_url": "sqlite+aiosqlite:///:memory:",
        "redis_url": None,
        "jwt_secret": "test-secret-0123456789-0123456789-abcdef",
    }
    base.update(overrides)
    return Settings(**base)  # type: ignore[arg-type]


def test_remote_http_provider_is_rejected() -> None:
    with pytest.raises(ValueError, match="HTTPS"):
        _settings(ai_api_base_url="http://api.example.com/v1")

    with pytest.raises(ValueError, match="HTTPS"):
        _settings(ai_ollama_base_url="http://192.168.1.10:11434/v1")


def test_loopback_http_provider_is_allowed() -> None:
    assert _settings(ai_ollama_base_url="http://127.0.0.1:11434/v1")
    assert _settings(ai_ollama_base_url="http://localhost:11434/v1")
    assert _settings(ai_api_base_url="https://api.example.com/v1")


def test_production_requires_independent_ai_run_key() -> None:
    with pytest.raises(ValueError, match="AI_RUN_ENCRYPTION_KEY"):
        _settings(environment="prod", jwt_secret="x" * 48, auto_create_tables=False)

    configured = _settings(
        environment="prod",
        jwt_secret="x" * 48,
        auto_create_tables=False,
        ai_run_encryption_key="y" * 48,
    )
    assert configured.ai_run_encryption_key is not None
