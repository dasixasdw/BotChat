"""文件绑定会话与消息（M3-FILES-CHAT）。

- `files.conversation_id`：会话内文件（可空，兼容独立传输/历史数据）
- `files.message_id`：发送成功后回填的消息 ID（可空）

Revision ID: 20261203_1200_files_chat
Revises: 20261202_1900_add_files
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261203_1200_files_chat"
down_revision = "20261202_1900_add_files"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("files") as batch:
        batch.add_column(
            sa.Column("conversation_id", sa.Uuid(as_uuid=True), nullable=True)
        )
        batch.add_column(sa.Column("message_id", sa.Uuid(as_uuid=True), nullable=True))
        batch.create_foreign_key(
            "fk_files_conversation_id_conversations",
            "conversations",
            ["conversation_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_foreign_key(
            "fk_files_message_id_messages",
            "messages",
            ["message_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_index(
            "ix_files_conversation_id_created_at", ["conversation_id", "created_at"]
        )
        batch.create_index("ix_files_message_id", ["message_id"])


def downgrade() -> None:
    with op.batch_alter_table("files") as batch:
        batch.drop_index("ix_files_message_id")
        batch.drop_index("ix_files_conversation_id_created_at")
        batch.drop_constraint("fk_files_message_id_messages", type_="foreignkey")
        batch.drop_constraint("fk_files_conversation_id_conversations", type_="foreignkey")
        batch.drop_column("message_id")
        batch.drop_column("conversation_id")
