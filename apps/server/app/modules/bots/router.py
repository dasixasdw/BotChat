"""Bot HTTP 接口（M2-BOT）。

- `POST   /bots`                       创建 Bot（生成 ML-KEM 密钥并托管 seed）
- `GET    /bots`                       列出我的 Bot
- `GET    /bots/{id}`                  查询 Bot（仅 owner）
- `PATCH  /bots/{id}`                  更新 Bot 配置（仅 owner）
- `DELETE /bots/{id}`                  软删除（仅 owner）
- `POST   /bots/{id}/rotate-key`       轮换密钥（旧版本保留用于解密历史）
- `GET    /bots/{id}/public-key`       查询公钥包（任意登录用户，给 Bot 发消息前拉取）
- `POST   /conversations/{id}/bots/{id}`  绑定 Bot 到会话（幂等）
- `DELETE /conversations/{id}/bots/{id}`  解绑 Bot（幂等）
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Path, status

from app.api.deps import CurrentUserDep
from app.modules.bots.deps import BotServiceDep
from app.modules.bots.schemas import (
    BotBindRequest,
    BotCreateRequest,
    BotListOut,
    BotOut,
    BotPublicKeyOut,
    BotUpdateRequest,
)

router = APIRouter(tags=["bots"])

BotId = Annotated[uuid.UUID, Path(description="Bot ID")]
ConversationId = Annotated[uuid.UUID, Path(description="会话 ID")]


@router.post(
    "/bots",
    response_model=BotOut,
    status_code=status.HTTP_201_CREATED,
    summary="创建 Bot（服务端生成并托管 ML-KEM 密钥）",
)
async def create_bot(
    payload: BotCreateRequest,
    user: CurrentUserDep,
    service: BotServiceDep,
) -> BotOut:
    return await service.create_bot(user, payload)


@router.get("/bots", response_model=BotListOut, summary="列出我的 Bot")
async def list_bots(user: CurrentUserDep, service: BotServiceDep) -> BotListOut:
    return await service.list_bots(user)


@router.get("/bots/{bot_id}", response_model=BotOut, summary="查询 Bot（仅 owner）")
async def get_bot(bot_id: BotId, user: CurrentUserDep, service: BotServiceDep) -> BotOut:
    return await service.get_bot(user, bot_id)


@router.patch("/bots/{bot_id}", response_model=BotOut, summary="更新 Bot 配置（仅 owner）")
async def update_bot(
    bot_id: BotId,
    payload: BotUpdateRequest,
    user: CurrentUserDep,
    service: BotServiceDep,
) -> BotOut:
    return await service.update_bot(user, bot_id, payload)


@router.delete(
    "/bots/{bot_id}", status_code=status.HTTP_204_NO_CONTENT, summary="删除 Bot（软删除）"
)
async def delete_bot(bot_id: BotId, user: CurrentUserDep, service: BotServiceDep) -> None:
    await service.delete_bot(user, bot_id)


@router.post(
    "/bots/{bot_id}/rotate-key",
    response_model=BotPublicKeyOut,
    summary="轮换 Bot 密钥（旧版本保留用于解密历史）",
)
async def rotate_key(
    bot_id: BotId, user: CurrentUserDep, service: BotServiceDep
) -> BotPublicKeyOut:
    return await service.rotate_key(user, bot_id)


@router.get(
    "/bots/{bot_id}/public-key",
    response_model=BotPublicKeyOut,
    summary="查询 Bot 公钥包（任意登录用户，给 Bot 发消息前拉取）",
)
async def get_public_key(
    bot_id: BotId, _: CurrentUserDep, service: BotServiceDep
) -> BotPublicKeyOut:
    return await service.get_public_key(bot_id)


@router.post(
    "/conversations/{conversation_id}/bots/{bot_id}",
    response_model=BotOut,
    summary="把 Bot 绑定到会话（作为 bot 成员，幂等；可选触发策略）",
)
async def bind_bot(
    conversation_id: ConversationId,
    bot_id: BotId,
    user: CurrentUserDep,
    service: BotServiceDep,
    payload: BotBindRequest | None = None,
) -> BotOut:
    trigger = payload.trigger if payload is not None else "mention"
    return await service.bind_to_conversation(user, bot_id, conversation_id, trigger)


@router.delete(
    "/conversations/{conversation_id}/bots/{bot_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="把 Bot 从会话解绑（幂等）",
)
async def unbind_bot(
    conversation_id: ConversationId,
    bot_id: BotId,
    user: CurrentUserDep,
    service: BotServiceDep,
) -> None:
    await service.unbind_from_conversation(user, bot_id, conversation_id)


__all__ = ["router"]
