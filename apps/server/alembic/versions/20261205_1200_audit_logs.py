"""新增审计日志表（M3-OPS-2）。

Revision ID: 20261205_1200_audit_logs
Revises: 20261204_1500_sender_identity
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261205_1200_audit_logs"
down_revision = "20261204_1500_sender_identity"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("actor_type", sa.String(length=16), nullable=False),
        sa.Column("actor_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("target_type", sa.String(length=32), nullable=True),
        sa.Column("target_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("conversation_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("ip", sa.String(length=64), nullable=True),
        sa.Column("user_agent", sa.String(length=256), nullable=True),
        sa.Column("request_id", sa.String(length=64), nullable=True),
        sa.Column(
            "detail",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            server_default="{}",
            nullable=False,
        ),
        sa.Column(
            "occurred_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_audit_logs_action_occurred_at", "audit_logs", ["action", "occurred_at"]
    )
    op.create_index(
        "ix_audit_logs_actor_id_occurred_at", "audit_logs", ["actor_id", "occurred_at"]
    )
    op.create_index(
        "ix_audit_logs_conversation_id_occurred_at",
        "audit_logs",
        ["conversation_id", "occurred_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_audit_logs_conversation_id_occurred_at", table_name="audit_logs")
    op.drop_index("ix_audit_logs_actor_id_occurred_at", table_name="audit_logs")
    op.drop_index("ix_audit_logs_action_occurred_at", table_name="audit_logs")
    op.drop_table("audit_logs")
