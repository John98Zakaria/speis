"""Household money & environmental impact resolution and write-time event snapshotting."""

from datetime import datetime
from statistics import median_low
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import and_, delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from speis.db.models import (
    EventImpact,
    Food,
    FoodHabit,
    FoodImpact,
    FoodPriceHabit,
    FoodReferencePrice,
    Household,
    HouseholdImpactSettings,
    LotPrice,
    pack_size,
)
from speis.foods.catalog import catalog_footprint, catalog_price_cents
from speis.stock.apply import LotKey

MAX_RECENT_PRICES = 10
RESCUE_WINDOW_DAYS = 3
DEFAULT_COUNTRY = "DE"
DEFAULT_CURRENCY = "EUR"


async def household_locale_settings(db: AsyncSession, household_id: UUID) -> tuple[str, str]:
    """(country, currency) for a household, defaulting to Germany / EUR."""
    row = await db.get(HouseholdImpactSettings, household_id)
    if row is None:
        return DEFAULT_COUNTRY, DEFAULT_CURRENCY
    return row.country, row.currency


async def remember_receipt_price(
    db: AsyncSession,
    household_id: UUID,
    key: LotKey,
    unit_price_cents: int,
) -> None:
    """Stores an exact receipt price on the lot key and updates the household's price habit."""
    _, currency = await household_locale_settings(db, household_id)
    habit = await db.get(FoodPriceHabit, (household_id, key.food_id))
    recent = [*(habit.recent_unit_prices_cents if habit else []), unit_price_cents][
        -MAX_RECENT_PRICES:
    ]
    habit_stmt = pg_insert(FoodPriceHabit).values(
        household_id=household_id,
        food_id=key.food_id,
        recent_unit_prices_cents=recent,
    )
    await db.execute(
        habit_stmt.on_conflict_do_update(
            index_elements=[FoodPriceHabit.household_id, FoodPriceHabit.food_id],
            set_={"recent_unit_prices_cents": habit_stmt.excluded.recent_unit_prices_cents},
        )
    )

    existing = await db.scalar(
        select(LotPrice).where(
            LotPrice.household_id == household_id,
            LotPrice.food_id == key.food_id,
            LotPrice.location_id == key.location_id,
            LotPrice.expires_on.is_not_distinct_from(key.expires_on),
            LotPrice.variant.is_not_distinct_from(key.variant),
        )
    )
    if existing is not None:
        existing.unit_price_cents = unit_price_cents
        existing.currency = currency
        existing.price_source = "receipt"
    else:
        db.add(
            LotPrice(
                id=uuid4(),
                household_id=household_id,
                food_id=key.food_id,
                location_id=key.location_id,
                expires_on=key.expires_on,
                variant=key.variant,
                unit_price_cents=unit_price_cents,
                currency=currency,
                price_source="receipt",
            )
        )


async def carry_lot_price(
    db: AsyncSession,
    household_id: UUID,
    source: LotKey,
    dests: list[LotKey],
    *,
    source_kept: bool,
) -> None:
    """Moves or copies a lot's exact receipt price when its key changes (SetExpiry, Move,
    SetVariant, SetFood, Open, Freeze)."""
    if not dests:
        return
    existing = await db.scalar(
        select(LotPrice).where(
            LotPrice.household_id == household_id,
            LotPrice.food_id == source.food_id,
            LotPrice.location_id == source.location_id,
            LotPrice.expires_on.is_not_distinct_from(source.expires_on),
            LotPrice.variant.is_not_distinct_from(source.variant),
        )
    )
    if existing is None:
        return
    unit_price_cents = existing.unit_price_cents
    currency = existing.currency
    price_source = existing.price_source
    for dest in dests:
        target = await db.scalar(
            select(LotPrice).where(
                LotPrice.household_id == household_id,
                LotPrice.food_id == dest.food_id,
                LotPrice.location_id == dest.location_id,
                LotPrice.expires_on.is_not_distinct_from(dest.expires_on),
                LotPrice.variant.is_not_distinct_from(dest.variant),
            )
        )
        if target is not None:
            target.unit_price_cents = unit_price_cents
            target.currency = currency
            target.price_source = price_source
        else:
            db.add(
                LotPrice(
                    id=uuid4(),
                    household_id=household_id,
                    food_id=dest.food_id,
                    location_id=dest.location_id,
                    expires_on=dest.expires_on,
                    variant=dest.variant,
                    unit_price_cents=unit_price_cents,
                    currency=currency,
                    price_source=price_source,
                )
            )
        if dest.food_id != source.food_id and price_source == "receipt":
            habit = await db.get(FoodPriceHabit, (household_id, dest.food_id))
            recent = [*(habit.recent_unit_prices_cents if habit else []), unit_price_cents][
                -MAX_RECENT_PRICES:
            ]
            habit_stmt = pg_insert(FoodPriceHabit).values(
                household_id=household_id,
                food_id=dest.food_id,
                recent_unit_prices_cents=recent,
            )
            await db.execute(
                habit_stmt.on_conflict_do_update(
                    index_elements=[FoodPriceHabit.household_id, FoodPriceHabit.food_id],
                    set_={"recent_unit_prices_cents": habit_stmt.excluded.recent_unit_prices_cents},
                )
            )
    if not source_kept:
        await db.execute(delete(LotPrice).where(LotPrice.id == existing.id))


async def resolve_unit_price(
    db: AsyncSession,
    household_id: UUID,
    food: Food,
    key: LotKey,
) -> tuple[int, str, bool]:
    """3-tier price cascade: exact lot receipt -> household median -> country ref -> DE/category.
    Returns (unit_price_cents, currency, value_exact)."""
    lot_price = await db.scalar(
        select(LotPrice).where(
            and_(
                LotPrice.household_id == household_id,
                LotPrice.food_id == key.food_id,
                LotPrice.location_id == key.location_id,
                LotPrice.expires_on.is_not_distinct_from(key.expires_on),
                LotPrice.variant.is_not_distinct_from(key.variant),
            )
        )
    )
    if lot_price is not None:
        return lot_price.unit_price_cents, lot_price.currency, lot_price.price_source == "receipt"

    country, currency = await household_locale_settings(db, household_id)

    habit = await db.get(FoodPriceHabit, (household_id, food.id))
    if habit is not None and habit.recent_unit_prices_cents:
        return int(median_low(habit.recent_unit_prices_cents)), currency, False

    ref = await db.get(FoodReferencePrice, (food.id, country))
    if ref is None and country != DEFAULT_COUNTRY:
        ref = await db.get(FoodReferencePrice, (food.id, DEFAULT_COUNTRY))
    if ref is not None:
        return ref.unit_price_cents, ref.currency, False

    return catalog_price_cents(food.key, food.category), currency, False


async def resolve_footprint(db: AsyncSession, food: Food) -> tuple[int, int, int]:
    """Returns (weight_g, co2e_g, water_l) per typical unit/pack."""
    impact = await db.get(FoodImpact, food.id)
    if impact is not None:
        return impact.avg_weight_g, impact.co2e_g, impact.water_l
    return catalog_footprint(food.key, food.category)


async def record_event_impact(
    db: AsyncSession,
    household_id: UUID,
    event_id: UUID,
    kind: str,
    food: Food,
    key: LotKey,
    units: int,
    occurred_at: datetime,
) -> None:
    """Snapshots money and environmental impact onto `event_impacts` at write time."""
    if kind not in ("use_up", "freeze", "discard") or units <= 0:
        return

    household = await db.get_one(Household, household_id)
    habit = await db.get(FoodHabit, (household_id, food.id))
    per_pack = pack_size(food, habit)
    packs = units / per_pack if per_pack is not None and per_pack > 0 else float(units)

    unit_price_cents, currency, value_exact = await resolve_unit_price(db, household_id, food, key)
    avg_weight_g, co2e_g, water_l = await resolve_footprint(db, food)

    local_day = occurred_at.astimezone(ZoneInfo(household.timezone)).date()
    rescued = (
        kind in ("use_up", "freeze")
        and key.expires_on is not None
        and (key.expires_on - local_day).days <= RESCUE_WINDOW_DAYS
    )

    stmt = pg_insert(EventImpact).values(
        household_id=household_id,
        event_id=event_id,
        value_cents=max(1, round(unit_price_cents * packs)),
        currency=currency,
        co2e_g=max(1, round(co2e_g * packs)),
        weight_g=max(1, round(avg_weight_g * packs)),
        water_l=max(1, round(water_l * packs)),
        value_exact=value_exact,
        rescued=rescued,
    )
    await db.execute(stmt.on_conflict_do_nothing())
