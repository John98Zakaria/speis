"""event and recipe ids are unique per household, so another household's ids stay invisible

Revision ID: 5e8a2c4f6b13
Revises: 2d6f8a0c4e17
Create Date: 2026-12-11 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "5e8a2c4f6b13"
down_revision: str | Sequence[str] | None = "2d6f8a0c4e17"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("pk_events", "events", type_="primary")
    op.create_primary_key("pk_events", "events", ["household_id", "id"])

    op.add_column("recipe_ingredients", sa.Column("household_id", sa.Uuid(), nullable=True))
    op.execute(
        "update recipe_ingredients i set household_id = r.household_id"
        " from recipes r where r.id = i.recipe_id"
    )
    op.alter_column("recipe_ingredients", "household_id", nullable=False)
    op.drop_constraint(
        "fk_recipe_ingredients_recipe_id_recipes", "recipe_ingredients", type_="foreignkey"
    )
    op.drop_constraint("pk_recipe_ingredients", "recipe_ingredients", type_="primary")
    op.drop_constraint("uq_recipe_ingredients_food", "recipe_ingredients", type_="unique")
    op.drop_constraint("pk_recipes", "recipes", type_="primary")
    op.create_primary_key("pk_recipes", "recipes", ["household_id", "id"])
    # The new primary key leads with household_id, so it serves every lookup this index did.
    op.drop_index("ix_recipes_household_id", table_name="recipes")
    op.create_primary_key(
        "pk_recipe_ingredients", "recipe_ingredients", ["household_id", "recipe_id", "position"]
    )
    op.create_unique_constraint(
        "uq_recipe_ingredients_food",
        "recipe_ingredients",
        ["household_id", "recipe_id", "food_id"],
    )
    op.create_foreign_key(
        "fk_recipe_ingredients_household_id_recipes",
        "recipe_ingredients",
        "recipes",
        ["household_id", "recipe_id"],
        ["household_id", "id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    # Ids shared by two households cannot both stay once ids are global again; the newer goes.
    op.execute("delete from events a using events b where a.id = b.id and a.seq > b.seq")
    op.execute(
        "delete from recipes a using recipes b"
        " where a.id = b.id and (a.created_at, a.household_id) > (b.created_at, b.household_id)"
    )
    op.drop_constraint(
        "fk_recipe_ingredients_household_id_recipes", "recipe_ingredients", type_="foreignkey"
    )
    op.drop_constraint("uq_recipe_ingredients_food", "recipe_ingredients", type_="unique")
    op.drop_constraint("pk_recipe_ingredients", "recipe_ingredients", type_="primary")
    op.drop_constraint("pk_recipes", "recipes", type_="primary")
    op.create_primary_key("pk_recipes", "recipes", ["id"])
    op.create_index("ix_recipes_household_id", "recipes", ["household_id"])
    op.create_primary_key("pk_recipe_ingredients", "recipe_ingredients", ["recipe_id", "position"])
    op.create_unique_constraint(
        "uq_recipe_ingredients_food", "recipe_ingredients", ["recipe_id", "food_id"]
    )
    op.create_foreign_key(
        "fk_recipe_ingredients_recipe_id_recipes",
        "recipe_ingredients",
        "recipes",
        ["recipe_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.drop_column("recipe_ingredients", "household_id")

    op.drop_constraint("pk_events", "events", type_="primary")
    op.create_primary_key("pk_events", "events", ["id"])
