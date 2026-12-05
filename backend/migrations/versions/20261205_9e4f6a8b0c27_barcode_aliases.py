"""barcode aliases

Revision ID: 9e4f6a8b0c27
Revises: 5b7c9d1e3f45
Create Date: 2026-12-05 16:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "9e4f6a8b0c27"
down_revision: str | Sequence[str] | None = "5b7c9d1e3f45"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "barcode_aliases",
        sa.Column("household_id", sa.Uuid(), nullable=False),
        sa.Column("barcode", sa.Text(), nullable=False),
        sa.Column("food_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["food_id"],
            ["foods.id"],
            name=op.f("fk_barcode_aliases_food_id_foods"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["household_id"],
            ["households.id"],
            name=op.f("fk_barcode_aliases_household_id_households"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("household_id", "barcode", name=op.f("pk_barcode_aliases")),
    )


def downgrade() -> None:
    op.drop_table("barcode_aliases")
