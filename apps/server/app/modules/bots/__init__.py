"""Bot 模块（M2-BOT）：CRUD、密钥托管、会话绑定、触发与 Bot 加密适配。

对外只暴露本文件导出的名字；其他模块请 `from app.modules.bots import ...`。
AI 运行记录（`ai_runs`）由 `app.modules.ai` 统一持有。
"""

from app.modules.bots.crypto import BotCryptoAdapter
from app.modules.bots.models import Bot, BotKey
from app.modules.bots.repository import BotRepository
from app.modules.bots.schemas import (
    BotBindRequest,
    BotCreateRequest,
    BotListOut,
    BotOut,
    BotPublicKeyOut,
    BotUpdateRequest,
)
from app.modules.bots.service import BotService
from app.modules.bots.trigger import (
    register_trigger_handlers,
    should_trigger,
    unregister_trigger_handlers,
)

__all__ = [
    "Bot",
    "BotBindRequest",
    "BotCreateRequest",
    "BotCryptoAdapter",
    "BotKey",
    "BotListOut",
    "BotOut",
    "BotPublicKeyOut",
    "BotRepository",
    "BotService",
    "BotUpdateRequest",
    "register_trigger_handlers",
    "should_trigger",
    "unregister_trigger_handlers",
]
