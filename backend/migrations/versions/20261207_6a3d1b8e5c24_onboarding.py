"""users remember onboarding and when the daily reminder arrives

Revision ID: 6a3d1b8e5c24
Revises: 4c2e8a1f6b90
Create Date: 2026-12-07 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "6a3d1b8e5c24"
down_revision: str | Sequence[str] | None = "4c2e8a1f6b90"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("onboarded_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "users", sa.Column("digest_time", sa.Time(), server_default="08:00", nullable=False)
    )
    op.execute("update users set onboarded_at = created_at")


def downgrade() -> None:
    op.drop_column("users", "digest_time")
    op.drop_column("users", "onboarded_at")
