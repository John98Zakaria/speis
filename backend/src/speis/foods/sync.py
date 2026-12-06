from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from speis.db.models import Food, FoodTerm
from speis.foods.catalog import Catalog, tile_label
from speis.foods.terms import insert_terms


async def sync_foods(db: AsyncSession, catalog: Catalog) -> int:
    """Upserts the built-in foods and rebuilds their search terms. Safe to run again."""
    rows = [
        {
            "id": food.id,
            "key": food.key,
            "household_id": None,
            "name_de": food.name.de,
            "name_en": food.name.en,
            "short_de": food.short.de if food.short else tile_label(food.name.de),
            "short_en": food.short.en if food.short else tile_label(food.name.en),
            "aliases": food.aliases,
            "category": food.category,
            "location_kind": food.location,
            "shelf_life_days": {
                kind: days
                for kind, days in (
                    ("fridge", food.shelf_life_days.fridge),
                    ("freezer", food.shelf_life_days.freezer),
                    ("pantry", food.shelf_life_days.pantry),
                )
                if days is not None
            },
            "opened_days": food.opened_days,
            "date_kind": food.date_kind,
            "off_categories": food.off_categories,
            "off_name_words": food.off_name_words,
            "off_not_categories": food.off_not_categories,
            "off_fallback_words": food.off_fallback_words,
            "variants": food.variants,
            "pack_size": food.pack_size,
        }
        for food in catalog.foods
    ]
    statement = insert(Food).values(rows)
    await db.execute(
        statement.on_conflict_do_update(
            index_elements=[Food.id],
            set_={
                column: statement.excluded[column]
                for column in rows[0]
                if column not in ("id", "household_id")
            },
            where=Food.household_id.is_(None),
        )
    )
    await db.execute(delete(FoodTerm).where(FoodTerm.household_id.is_(None)))
    await insert_terms(
        db,
        None,
        (
            (food.id, term)
            for food in catalog.foods
            for term in (food.name.de, food.name.en, *food.aliases)
        ),
    )
    return len(rows)
