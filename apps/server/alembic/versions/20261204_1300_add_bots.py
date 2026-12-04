"""新增 Bot 与 Bot 密钥版本表（M2-BOT）。

- `bots`：Bot 定义（id 为 Principal ID，owner_id 为创建者）。
- `bot_keys`：Bot 的密钥版本；公钥包明文，私钥 seed 由服务端主密钥加密后存储。

Revision ID: 20261204_1300_add_bots
Revises: 20261204_1200_ai_run_bots
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261204_1300_add_bots"
down_revision = "20261204_1200_ai_run_bots"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "bots",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("owner_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("avatar_url", sa.Text(), nullable=True),
        sa.Column("description", sa.String(length=256), nullable=True),
        sa.Column("provider", sa.String(length=32), nullable=True),
        sa.Column("model", sa.String(length=128), nullable=True),
        sa.Column("system_prompt", sa.Text(), nullable=True),
        sa.Column(
            "params",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            server_default="{}",
            nullable=False,
        ),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["users.id"],
            name="fk_bots_owner_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_bots"),
    )
    op.create_index("ix_bots_owner_id", "bots", ["owner_id"])

    op.create_table(
        "bot_keys",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("bot_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("public_key_bundle", sa.Text(), nullable=False),
        sa.Column("encrypted_seed_768", sa.Text(), nullable=False),
        sa.Column("encrypted_seed_1024", sa.Text(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["bot_id"],
            ["bots.id"],
            name="fk_bot_keys_bot_id_bots",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_bot_keys"),
        sa.UniqueConstraint("bot_id", "version", name="uq_bot_keys_bot_id_version"),
    )
    op.create_index("ix_bot_keys_bot_id", "bot_keys", ["bot_id"])


def downgrade() -> None:
    op.drop_index("ix_bot_keys_bot_id", table_name="bot_keys")
    op.drop_table("bot_keys")
    op.drop_index("ix_bots_owner_id", table_name="bots")
    op.drop_table("bots")
