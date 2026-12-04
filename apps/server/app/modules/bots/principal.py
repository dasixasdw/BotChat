"""Bot 模块的 Principal provider（供会话/消息模块统一解析主体信息）。"""

from __future__ import annotations

import uuid

from app.core.db import session_scope
from app.core.principals import PrincipalInfo, PrincipalType
from app.modules.bots.repository import BotRepository


class BotPrincipalProvider:
    """把 Bot 解析为统一 PrincipalInfo（type=bot，展示名为 Bot.name）。"""

    principal_type: PrincipalType = "bot"

    async def resolve(self, ids: list[uuid.UUID]) -> dict[uuid.UUID, PrincipalInfo]:
        if not ids:
            return {}
        async with session_scope() as session:
            bots = await BotRepository(session).list_by_ids(ids)
        return {
            bot.id: PrincipalInfo(
                type="bot",
                id=bot.id,
                display_name=bot.name,
                avatar_url=bot.avatar_url,
            )
            for bot in bots
        }

    async def exists(self, principal_id: uuid.UUID) -> bool:
        async with session_scope() as session:
            return await BotRepository(session).get_active_bot(principal_id) is not None


__all__ = ["BotPrincipalProvider"]
