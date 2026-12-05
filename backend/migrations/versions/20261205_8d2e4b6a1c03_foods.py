"""foods, food terms and food habits

Revision ID: 8d2e4b6a1c03
Revises: 3a1f0c9e2b71
Create Date: 2026-12-05 14:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "8d2e4b6a1c03"
down_revision: str | Sequence[str] | None = "3a1f0c9e2b71"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("create extension if not exists pg_trgm")
    op.execute("create extension if not exists unaccent")
    op.create_table(
        "foods",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("key", sa.Text(), nullable=True),
        sa.Column("household_id", sa.Uuid(), nullable=True),
        sa.Column("name_de", sa.Text(), nullable=False),
        sa.Column("name_en", sa.Text(), nullable=False),
        sa.Column("short_de", sa.Text(), nullable=False),
        sa.Column("short_en", sa.Text(), nullable=False),
        sa.Column("aliases", postgresql.ARRAY(sa.Text()), server_default="{}", nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("location_kind", sa.Text(), nullable=False),
        sa.Column("shelf_life_days", postgresql.JSONB(), server_default="{}", nullable=False),
        sa.Column("opened_days", sa.Integer(), nullable=True),
        sa.Column("date_kind", sa.Text(), nullable=False),
        sa.Column(
            "off_categories", postgresql.ARRAY(sa.Text()), server_default="{}", nullable=False
        ),
        sa.CheckConstraint(
            "(key is null) = (household_id is not null)", name=op.f("ck_foods_built_in_xor_custom")
        ),
        sa.CheckConstraint(
            "date_kind in ('use_by', 'best_before')", name=op.f("ck_foods_date_kind")
        ),
        sa.CheckConstraint(
            "location_kind in ('fridge', 'freezer', 'pantry', 'other')",
            name=op.f("ck_foods_location_kind"),
        ),
        sa.ForeignKeyConstraint(
            ["household_id"],
            ["households.id"],
            name=op.f("fk_foods_household_id_households"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_foods")),
        sa.UniqueConstraint("key", name=op.f("uq_foods_key")),
    )
    op.create_index(op.f("ix_foods_household_id"), "foods", ["household_id"], unique=False)
    op.create_table(
        "food_terms",
        sa.Column("food_id", sa.Uuid(), nullable=False),
        sa.Column("household_id", sa.Uuid(), nullable=True),
        sa.Column("term", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(
            ["food_id"], ["foods.id"], name=op.f("fk_food_terms_food_id_foods"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("food_id", "term", name=op.f("pk_food_terms")),
    )
    op.create_index(
        op.f("ix_food_terms_household_id"), "food_terms", ["household_id"], unique=False
    )
    op.create_index(
        "ix_food_terms_term_trgm",
        "food_terms",
        ["term"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"term": "gin_trgm_ops"},
    )
    op.create_table(
        "food_habits",
        sa.Column("household_id", sa.Uuid(), nullable=False),
        sa.Column("food_id", sa.Uuid(), nullable=False),
        sa.Column("default_location_id", sa.Uuid(), nullable=True),
        sa.Column("recent_shelf_lives", postgresql.JSONB(), server_default="{}", nullable=False),
        sa.Column("add_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("last_added_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("staple", sa.Boolean(), server_default="true", nullable=False),
        sa.ForeignKeyConstraint(
            ["default_location_id"],
            ["locations.id"],
            name=op.f("fk_food_habits_default_location_id_locations"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["food_id"], ["foods.id"], name=op.f("fk_food_habits_food_id_foods"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["household_id"],
            ["households.id"],
            name=op.f("fk_food_habits_household_id_households"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("household_id", "food_id", name=op.f("pk_food_habits")),
    )


def downgrade() -> None:
    op.drop_table("food_habits")
    op.drop_index("ix_food_terms_term_trgm", table_name="food_terms")
    op.drop_index(op.f("ix_food_terms_household_id"), table_name="food_terms")
    op.drop_table("food_terms")
    op.drop_index(op.f("ix_foods_household_id"), table_name="foods")
    op.drop_table("foods")
