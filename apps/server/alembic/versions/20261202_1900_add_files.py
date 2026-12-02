"""新增文件密文缓存表（M3-FILES）。

存储模型：服务端只保存客户端加密后的密文，按密文 sha256 内容寻址；
分享令牌只存 sha256（`share_token_hash`），数据库泄漏不能直接换取下载权限。

Revision ID: 20261202_1900_add_files
Revises: 20261201_1200_add_user_pubkey
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261202_1900_add_files"
down_revision = "20261201_1200_add_user_pubkey"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "files",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("content_type", sa.String(length=128), nullable=False),
        sa.Column("size", sa.BigInteger(), nullable=False),
        sa.Column("ciphertext_sha256", sa.String(length=64), nullable=False),
        sa.Column("storage_key", sa.String(length=255), nullable=False),
        sa.Column("share_token_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_files"),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["users.id"],
            name="fk_files_owner_id_users",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("share_token_hash", name="uq_files_share_token_hash"),
    )
    op.create_index("ix_files_owner_id_created_at", "files", ["owner_id", "created_at"])
    op.create_index("ix_files_storage_key", "files", ["storage_key"])
    op.create_index("ix_files_ciphertext_sha256", "files", ["ciphertext_sha256"])


def downgrade() -> None:
    op.drop_index("ix_files_ciphertext_sha256", table_name="files")
    op.drop_index("ix_files_storage_key", table_name="files")
    op.drop_index("ix_files_owner_id_created_at", table_name="files")
    op.drop_table("files")
