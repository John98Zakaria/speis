"""foods matched by a word in the Open Food Facts product name

Revision ID: 6c00f66ee4b4
Revises: 7f2b9c4d1e68
Create Date: 2026-12-09 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "6c00f66ee4b4"
down_revision: str | Sequence[str] | None = "7f2b9c4d1e68"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "foods",
        sa.Column(
            "off_name_words", postgresql.ARRAY(sa.Text()), server_default="{}", nullable=False
        ),
    )


def downgrade() -> None:
    op.drop_column("foods", "off_name_words")
