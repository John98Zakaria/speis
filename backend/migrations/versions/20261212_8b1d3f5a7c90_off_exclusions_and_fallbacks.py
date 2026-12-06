"""foods that exclude Open Food Facts categories and match by name when no category does

Revision ID: 8b1d3f5a7c90
Revises: 5e8a2c4f6b13
Create Date: 2026-12-12 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "8b1d3f5a7c90"
down_revision: str | Sequence[str] | None = "5e8a2c4f6b13"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for column in ("off_not_categories", "off_fallback_words"):
        op.add_column(
            "foods",
            sa.Column(column, postgresql.ARRAY(sa.Text()), server_default="{}", nullable=False),
        )


def downgrade() -> None:
    op.drop_column("foods", "off_fallback_words")
    op.drop_column("foods", "off_not_categories")
