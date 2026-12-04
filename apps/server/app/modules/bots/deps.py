"""FastAPI 依赖装配（Bot 域）：会话 + 配置（主密钥经配置注入）。"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.modules.bots.service import BotService

SessionDep = Annotated[AsyncSession, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_bot_service(session: SessionDep, settings: SettingsDep) -> BotService:
    return BotService(session, settings)


BotServiceDep = Annotated[BotService, Depends(get_bot_service)]


__all__ = ["BotServiceDep", "SessionDep", "SettingsDep", "get_bot_service"]
