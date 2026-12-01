"""用户资料 HTTP 接口（含 E2EE 公钥分发）。"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUserDep
from app.core.db import get_session
from app.modules.users.schemas import (
    PublicKeyOut,
    UpdatePublicKeyRequest,
    UserOut,
)
from app.modules.users.service import UserService

router = APIRouter(tags=["users"])

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_user_service(session: SessionDep) -> UserService:
    return UserService(session)


UserServiceDep = Annotated[UserService, Depends(get_user_service)]


@router.get("/me", response_model=UserOut, summary="当前登录用户")
async def get_me(user: CurrentUserDep) -> UserOut:
    return UserOut.model_validate(user)


@router.put(
    "/me/public-key",
    response_model=PublicKeyOut,
    summary="上报本机公钥（私钥永不提交）",
)
async def update_public_key(
    payload: UpdatePublicKeyRequest,
    user: CurrentUserDep,
    service: UserServiceDep,
) -> PublicKeyOut:
    return await service.set_public_key(
        user, public_key=payload.public_key, algorithm=payload.algorithm
    )


@router.get(
    "/users/{user_id}/public-key",
    response_model=PublicKeyOut,
    summary="查询某用户公钥（发给对方前需要）",
)
async def get_public_key(
    user_id: Annotated[uuid.UUID, Path(description="目标用户 ID")],
    _: CurrentUserDep,
    service: UserServiceDep,
) -> PublicKeyOut:
    return await service.get_public_key(user_id)
