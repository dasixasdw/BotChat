"""为 ai_runs 补 Bot 外键与任务幂等唯一约束（M2-BOT 接入统一 Worker）。

- `ai_runs.bot_id` 增加 FK → `bots.id`（`ondelete=SET NULL`，用户运行仍可空）；
- 新增 `(bot_id, trigger_message_id)` 唯一约束：同一消息对同一 Bot 只产生一条运行记录。

SQLite 用 batch 模式重建表，避免 ALTER 限制。

Revision ID: 20261204_1400_ai_run_bot_fk
Revises: 20261204_1300_add_bots
"""

from __future__ import annotations

from alembic import op

revision = "20261204_1400_ai_run_bot_fk"
down_revision = "20261204_1300_add_bots"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("ai_runs") as batch:
        batch.create_foreign_key(
            "fk_ai_runs_bot_id_bots",
            "bots",
            ["bot_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_unique_constraint(
            "uq_ai_runs_bot_id_trigger_message_id",
            ["bot_id", "trigger_message_id"],
        )


def downgrade() -> None:
    with op.batch_alter_table("ai_runs") as batch:
        batch.drop_constraint("uq_ai_runs_bot_id_trigger_message_id", type_="unique")
        batch.drop_constraint("fk_ai_runs_bot_id_bots", type_="foreignkey")
