"""新增 token 计量表（M3-USAGE）。

每次 AI 调用落一行：用户维度必填，Bot / 会话 / run 维度可空；
`bot_id` 与 `run_id` 暂不加外键（`bots` / `ai_runs` 属 M2，落表后再补）。

Revision ID: 20261203_1600_add_usage_records
Revises: 20261202_1900_add_files
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261203_1600_add_usage_records"
down_revision = "20261203_1200_files_chat"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "usage_records",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("bot_id", sa.Uuid(), nullable=True),
        sa.Column("conversation_id", sa.Uuid(), nullable=True),
        sa.Column("run_id", sa.Uuid(), nullable=True),
        sa.Column("provider", sa.String(length=64), server_default="", nullable=False),
        sa.Column("model", sa.String(length=128), server_default="", nullable=False),
        sa.Column("prompt_tokens", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("completion_tokens", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("total_tokens", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name="pk_usage_records"),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_usage_records_user_id_users", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["conversation_id"],
            ["conversations.id"],
            name="fk_usage_records_conversation_id_conversations",
            ondelete="SET NULL",
        ),
    )
    op.create_index("ix_usage_records_user_created", "usage_records", ["user_id", "created_at"])
    op.create_index(
        "ix_usage_records_conversation_created", "usage_records", ["conversation_id", "created_at"]
    )
    op.create_index("ix_usage_records_bot_created", "usage_records", ["bot_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_usage_records_bot_created", table_name="usage_records")
    op.drop_index("ix_usage_records_conversation_created", table_name="usage_records")
    op.drop_index("ix_usage_records_user_created", table_name="usage_records")
    op.drop_table("usage_records")
