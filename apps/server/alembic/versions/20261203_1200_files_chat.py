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
    op.add_column(
        "files",
        sa.Column("conversation_id", sa.Uuid(as_uuid=True), nullable=True),
    )
    op.add_column(
        "files",
        sa.Column("message_id", sa.Uuid(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_files_conversation_id_conversations",
        "files",
        "conversations",
        ["conversation_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_files_message_id_messages",
        "files",
        "messages",
        ["message_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_files_conversation_id_created_at", "files", ["conversation_id", "created_at"]
    )
    op.create_index("ix_files_message_id", "files", ["message_id"])


def downgrade() -> None:
    op.drop_index("ix_files_message_id", table_name="files")
    op.drop_index("ix_files_conversation_id_created_at", table_name="files")
    op.drop_constraint("fk_files_message_id_messages", "files", type_="foreignkey")
    op.drop_constraint("fk_files_conversation_id_conversations", "files", type_="foreignkey")
    op.drop_column("files", "message_id")
    op.drop_column("files", "conversation_id")
