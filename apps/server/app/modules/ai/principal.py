"""内置 AI 主体标识。

M2-AI 暂不依赖 M2-BOT 的 CRUD；会话内 AI 回复先使用固定 system principal，
后续 Bot 模块落地后可用真实 bot_id 替换。
"""

from __future__ import annotations

import uuid

AI_PRINCIPAL_ID = uuid.UUID("00000000-0000-0000-0000-00000000a1a1")
AI_PRINCIPAL_NAME = "RoboChat AI"
