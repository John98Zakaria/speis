"""a lot's variant, remembered per barcode and receipt line, and suggested by the catalog

Revision ID: 2d6f8a0c4e17
Revises: 7f2b9c4d1e68
Create Date: 2026-12-10 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "2d6f8a0c4e17"
down_revision: str | Sequence[str] | None = "7f2b9c4d1e68"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NATURAL_KEY = ["household_id", "food_id", "location_id", "expires_on"]


def upgrade() -> None:
    op.add_column("lots", sa.Column("variant", sa.Text(), nullable=True))
    op.drop_constraint("uq_lots_natural_key", "lots", type_="unique")
    op.create_unique_constraint(
        "uq_lots_natural_key",
        "lots",
        [*NATURAL_KEY, "variant"],
        postgresql_nulls_not_distinct=True,
    )
    op.add_column("barcode_aliases", sa.Column("variant", sa.Text(), nullable=True))
    op.add_column("receipt_aliases", sa.Column("variant", sa.Text(), nullable=True))
    op.add_column(
        "foods",
        sa.Column("variants", postgresql.ARRAY(sa.Text()), server_default="{}", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("foods", "variants")
    op.drop_column("receipt_aliases", "variant")
    op.drop_column("barcode_aliases", "variant")
    op.execute(
        "update lots l set units = merged.units from ("
        " select min(id::text)::uuid as id, sum(units) as units from lots"
        " group by household_id, food_id, location_id, expires_on having count(*) > 1"
        ") merged where l.id = merged.id"
    )
    op.execute(
        "delete from lots l using lots keep"
        " where l.household_id = keep.household_id and l.food_id = keep.food_id"
        " and l.location_id = keep.location_id"
        " and l.expires_on is not distinct from keep.expires_on and l.id::text > keep.id::text"
    )
    op.drop_constraint("uq_lots_natural_key", "lots", type_="unique")
    op.create_unique_constraint(
        "uq_lots_natural_key", "lots", NATURAL_KEY, postgresql_nulls_not_distinct=True
    )
    op.drop_column("lots", "variant")
