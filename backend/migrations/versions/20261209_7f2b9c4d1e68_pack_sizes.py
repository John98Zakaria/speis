"""foods counted by the piece, and how many pieces come in a pack

Revision ID: 7f2b9c4d1e68
Revises: e1a3c5f7b9d2
Create Date: 2026-12-09 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "7f2b9c4d1e68"
down_revision: str | Sequence[str] | None = "e1a3c5f7b9d2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("foods", "food_habits", "barcode_aliases")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(table, sa.Column("pack_size", sa.Integer(), nullable=True))
        op.create_check_constraint("pack_size", table, "pack_size > 0")


def downgrade() -> None:
    for table in TABLES:
        op.drop_constraint("pack_size", table, type_="check")
        op.drop_column(table, "pack_size")
