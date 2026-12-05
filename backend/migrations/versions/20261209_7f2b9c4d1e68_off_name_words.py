"""foods matched by a word in the Open Food Facts product name

Revision ID: 7f2b9c4d1e68
Revises: e1a3c5f7b9d2
Create Date: 2026-12-09 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "7f2b9c4d1e68"
down_revision: str | Sequence[str] | None = "e1a3c5f7b9d2"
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
