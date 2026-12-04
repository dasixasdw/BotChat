"""AI 运行支持 Bot 主体（M2-AI 为 M2-BOT 提供接入能力）。

变更：
- `ai_runs.actor_type`：`user`（现有用户 AI）/ `bot`（Bot 运行）；
- `ai_runs.bot_id` / `bot_name`：Bot 主体与展示名快照（逻辑引用，M2-BOT 落表后加 FK）；
- `ai_runs.user_id` 改为可空：Bot 运行不依赖真实 User；
- 新增 `(bot_id, created_at)` 索引。

SQLite 用 batch 模式重建表，避免 ALTER 限制。

Revision ID: 20261204_1200_ai_run_bots
Revises: 20261203_1700_ai_runs
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261204_1200_ai_run_bots"
down_revision = "20261203_1700_ai_runs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("ai_runs") as batch:
        batch.add_column(
            sa.Column("actor_type", sa.String(length=16), server_default="user", nullable=False)
        )
        batch.add_column(sa.Column("bot_id", sa.Uuid(as_uuid=True), nullable=True))
        batch.add_column(sa.Column("bot_name", sa.String(length=64), nullable=True))
        batch.alter_column(
            "user_id", existing_type=sa.Uuid(as_uuid=True), nullable=True
        )
        batch.create_index(
            "ix_ai_runs_bot_id_created_at", ["bot_id", "created_at"]
        )


def downgrade() -> None:
    with op.batch_alter_table("ai_runs") as batch:
        batch.drop_index("ix_ai_runs_bot_id_created_at")
        # 回滚前先清理 Bot 运行（user_id 为空），否则无法恢复 NOT NULL 约束
        op.execute("DELETE FROM ai_runs WHERE user_id IS NULL")
        batch.alter_column(
            "user_id", existing_type=sa.Uuid(as_uuid=True), nullable=False
        )
        batch.drop_column("bot_name")
        batch.drop_column("bot_id")
        batch.drop_column("actor_type")
