"""新增用户公钥列（E2EE 密钥分发）。

注意：alembic_version.version_num 是 VARCHAR(32)，**revision 字符串不得超过 32 字符**，
否则在 PostgreSQL 上会报 `value too long for type character varying(32)`。
本文件修订名刻意缩到 29 字符。

Revision ID: 20261201_1200_add_user_pubkey
Revises: 20260101_0000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261201_1200_add_user_pubkey"
down_revision = "20260101_0000"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("public_key", sa.Text(), nullable=True))
    op.add_column("users", sa.Column("key_algorithm", sa.String(length=32), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "key_algorithm")
    op.drop_column("users", "public_key")
