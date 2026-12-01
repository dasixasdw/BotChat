"""应用配置：pydantic-settings 从环境变量 / .env 读取。

所有可部署差异（数据库、Redis、密钥、开关）都必须收敛到这里，
业务代码通过 `get_settings()` 或 FastAPI 依赖注入获取，禁止散落 os.environ。
"""

from __future__ import annotations

import logging
from functools import lru_cache
from typing import Annotated, Any, Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_LOG_LEVELS = {"CRITICAL", "ERROR", "WARNING", "INFO", "DEBUG"}


class Settings(BaseSettings):
    """服务端配置。环境变量名不区分大小写，例如 `JWT_SECRET`、`DATABASE_URL`。"""

    model_config = SettingsConfigDict(
        env_file=(".env",),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
        validate_default=True,
    )

    # --- 应用 ---
    app_name: str = "BotChat"
    app_version: str = "0.1.5"
    environment: Literal["dev", "test", "staging", "prod"] = "dev"
    debug: bool = False
    api_prefix: str = "/api/v1"
    host: str = "127.0.0.1"
    port: int = 8000

    # --- 跨域：Tauri dev server 使用 127.0.0.1:1420，正式包为 tauri://localhost ---
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [
            "http://127.0.0.1:1420",
            "http://localhost:1420",
            "tauri://localhost",
            "http://tauri.localhost",
        ]
    )

    # --- 数据库 ---
    database_url: str = "postgresql+asyncpg://botchat:botchat@127.0.0.1:5432/botchat"
    database_echo: bool = False
    database_pool_size: int = 10
    database_max_overflow: int = 20
    # 仅开发便捷开关：启动时按 ORM 模型自动建表（生产禁止，必须走 Alembic）
    auto_create_tables: bool = False

    # --- Redis（为空表示禁用：本地无 Redis 时服务仍可启动，仅降级） ---
    redis_url: str | None = "redis://127.0.0.1:6379/0"
    redis_pool_size: int = 10

    # --- 认证 ---
    jwt_secret: str = "dev-insecure-secret-change-me-0123456789abcdef"
    jwt_algorithm: str = "HS256"
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 30
    single_device_login: bool = True

    # --- 消息 ---
    #: 消息可撤回时限（秒）；超时后只能由 owner/admin 处理
    message_recall_window_seconds: int = 120

    # --- 实时通信 ---
    ws_handshake_timeout_seconds: float = 5.0
    ws_max_message_bytes: int = 16 * 1024

    # --- 日志 ---
    log_level: str = "INFO"
    log_json: bool = True

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_cors_origins(cls, value: Any) -> Any:
        """支持 `CORS_ORIGINS=a,b` 与 JSON 数组两种写法。"""
        if isinstance(value, str):
            stripped = value.strip()
            if stripped.startswith("["):
                return value
            return [item.strip() for item in stripped.split(",") if item.strip()]
        return value

    @field_validator("jwt_secret")
    @classmethod
    def _validate_jwt_secret(cls, value: str) -> str:
        if len(value) < 32:
            msg = "JWT_SECRET 长度至少 32 位（HS256 要求足够熵）"
            raise ValueError(msg)
        return value

    @field_validator("log_level")
    @classmethod
    def _validate_log_level(cls, value: str) -> str:
        normalized = value.upper()
        if normalized not in _LOG_LEVELS:
            msg = f"invalid log level: {value}"
            raise ValueError(msg)
        return normalized

    @field_validator("redis_url", mode="before")
    @classmethod
    def _normalize_redis_url(cls, value: Any) -> Any:
        """空串或 `disabled/off/none/false` 表示禁用 Redis（单实例降级模式）。"""
        if isinstance(value, str):
            normalized = value.strip().lower()
            if normalized in {"", "off", "none", "false", "disabled"}:
                return None
        return value

    @property
    def log_level_int(self) -> int:
        return getattr(logging, self.log_level)

    @property
    def is_production(self) -> bool:
        return self.environment in {"staging", "prod"}

    def model_post_init(self, __context: Any) -> None:
        if (
            self.is_production
            and self.jwt_secret == "dev-insecure-secret-change-me-0123456789abcdef"
        ):
            msg = "JWT_SECRET 必须在生产环境显式配置"
            raise ValueError(msg)
        if self.is_production and self.auto_create_tables:
            msg = "AUTO_CREATE_TABLES 仅允许开发/测试环境使用（生产必须走 Alembic）"
            raise ValueError(msg)


@lru_cache
def get_settings() -> Settings:
    """进程级单例配置。测试中通过显式传入 Settings 覆盖。"""
    return Settings()
