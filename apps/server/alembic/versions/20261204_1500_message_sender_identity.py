"""为 messages 增加发送者身份快照列。

- `sender_display_name`：发送时的展示名（用户 display_name / Bot name）快照；
- `sender_avatar_url`：发送时的头像 URL 快照（可空）。

历史消息无法回填真实展示名，`sender_display_name` 落空串、`sender_avatar_url` 落 NULL；
客户端对空展示名需回退到 `sender_id` 对应的本地资料。

Revision ID: 20261204_1500_message_sender_identity
Revises: 20261204_1400_ai_run_bot_fk
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261204_1500_message_sender_identity"
down_revision = "20261204_1400_ai_run_bot_fk"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "messages",
        sa.Column("sender_display_name", sa.String(length=64), server_default="", nullable=False),
    )
    op.add_column(
        "messages",
        sa.Column("sender_avatar_url", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("messages", "sender_avatar_url")
    op.drop_column("messages", "sender_display_name")
