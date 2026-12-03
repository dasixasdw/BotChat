"""FastAPI 依赖：装配用量服务。"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.modules.usage.service import UsageService

SessionDep = Annotated[AsyncSession, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_usage_service(session: SessionDep, settings: SettingsDep) -> UsageService:
    return UsageService(session, settings)


UsageServiceDep = Annotated[UsageService, Depends(get_usage_service)]
