from collections.abc import Iterable, Sequence
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from speis.db.models import Food
from speis.foods.catalog import load_catalog
from speis.foods.flavors import guess_variant

_INSERT_TERMS = text(
    "insert into food_terms (food_id, household_id, term)"
    " select v.food_id, cast(:household_id as uuid), lower(unaccent(v.term))"
    " from unnest(cast(:food_ids as uuid[]), cast(:terms as text[])) as v (food_id, term)"
    " where btrim(v.term) <> ''"
    " on conflict do nothing"
)

_SEARCH = text(
    """
    with query as (select lower(unaccent(:q)) as q)
    select t.food_id
    from food_terms t
    cross join query
    left join food_habits h on h.food_id = t.food_id and h.household_id = :household_id
    where (t.household_id is null or t.household_id = :household_id)
      and (t.term % query.q or query.q <% t.term or starts_with(t.term, query.q))
    group by t.food_id, h.add_count
    order by max(
        greatest(similarity(t.term, query.q), word_similarity(query.q, t.term))
        + case when starts_with(t.term, query.q) or starts_with(query.q, t.term || ' ')
            then 0.5 else 0 end
      ) desc,
      max(similarity(t.term, query.q)) desc,
      coalesce(h.add_count, 0) desc,
      t.food_id
    limit :limit
    """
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


async def search_foods(db: AsyncSession, household_id: UUID, q: str, limit: int) -> list[UUID]:
    """Built-in and household foods whose terms resemble `q`, best match first. A term that `q`
    starts with as a whole word counts like a prefix, in typed search and on receipts alike: the
    first word names the product and the rest its variety, so "YOPRO BLAUBEERE" and "Gouda jung"
    find YoPro and Gouda, not Blaubeeren and Joghurt."""
    return list(await db.scalars(_SEARCH, {"q": q, "household_id": household_id, "limit": limit}))


async def guess_variants(db: AsyncSession, named: Sequence[tuple[str, UUID]]) -> list[str | None]:
    """For each product name or receipt line and the food it was matched to, the variety it
    names, from the food's own varieties and the catalog's flavors."""
    ids = {food_id for _, food_id in named}
    rows = await db.execute(
        select(Food.id, Food.name_de, Food.name_en, Food.variants).where(Food.id.in_(ids))
    )
    foods = {food_id: ([de, en], variants) for food_id, de, en, variants in rows}
    flavors = load_catalog().flavors
    return [
        guess_variant(name, *foods[food_id], flavors) if food_id in foods else None
        for name, food_id in named
    ]
