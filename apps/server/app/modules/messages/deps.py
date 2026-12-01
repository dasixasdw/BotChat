"""FastAPI 依赖装配（消息域）。"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.modules.messages.service import MessageService

SessionDep = Annotated[AsyncSession, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_message_service(session: SessionDep, settings: SettingsDep) -> MessageService:
    return MessageService(session, settings)


MessageServiceDep = Annotated[MessageService, Depends(get_message_service)]
