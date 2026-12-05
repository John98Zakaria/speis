"""lots know whether their date is an estimate

Revision ID: 4c2e8a1f6b90
Revises: e1a4c2b8d953
Create Date: 2026-12-06 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "4c2e8a1f6b90"
down_revision: str | Sequence[str] | None = "e1a4c2b8d953"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "lots", sa.Column("estimated", sa.Boolean(), server_default="false", nullable=False)
    )


def downgrade() -> None:
    op.drop_column("lots", "estimated")
