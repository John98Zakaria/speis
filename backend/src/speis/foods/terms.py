from collections.abc import Iterable
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

_INSERT_TERMS = text(
    "insert into food_terms (food_id, household_id, term)"
    " select v.food_id, cast(:household_id as uuid), lower(unaccent(v.term))"
    " from unnest(cast(:food_ids as uuid[]), cast(:terms as text[])) as v (food_id, term)"
    " where btrim(v.term) <> ''"
    " on conflict do nothing"
)


async def insert_terms(
    db: AsyncSession, household_id: UUID | None, terms: Iterable[tuple[UUID, str]]
) -> None:
    """Stores every name and alias normalized the way search normalizes a query."""
    pairs = list(terms)
    if pairs:
        await db.execute(
            _INSERT_TERMS,
            {
                "household_id": household_id,
                "food_ids": [food_id for food_id, _ in pairs],
                "terms": [term.strip() for _, term in pairs],
            },
        )
