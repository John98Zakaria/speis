import msgspec
import pytest
from litestar.testing import AsyncTestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from speis.cli import run_sync_foods
from speis.config import Settings
from speis.foods.catalog import built_in_food_id, load_catalog
from speis.foods.sync import sync_foods
from tests.conftest import MakeUser, main_household

MILK = str(built_in_food_id("milk"))


async def catalog(client: AsyncTestClient) -> dict:
    return (await client.get(f"/api/households/{await main_household(client)}/foods")).json()


async def search(client: AsyncTestClient, q: str) -> list[str | None]:
    household_id = await main_household(client)
    response = await client.get(f"/api/households/{household_id}/foods/search", params={"q": q})
    assert response.status_code == 200
    return [food["key"] for food in response.json()]


async def test_the_catalog_describes_every_built_in_food(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    household = (await anna.get(f"/api/households/{await main_household(anna)}")).json()
    locations = {loc["kind"]: loc["id"] for loc in household["locations"]}

    body = await catalog(anna)

    milk = next(food for food in body["foods"] if food["id"] == MILK)
    assert milk == {
        "id": MILK,
        "key": "milk",
        "custom": False,
        "name": {"de": "Milch", "en": "Milk"},
        "short": {"de": "Mi", "en": "Mi"},
        "icon": "milk",
        "aliases": ["Frischmilch", "Vollmilch", "fettarme Milch", "Kuhmilch", "whole milk"],
        "category": "dairy",
        "location_kind": "fridge",
        "shelf_life_days": {"fridge": 8, "freezer": 90},
        "opened_days": 3,
        "date_kind": "best_before",
        "add_count": 0,
        "min_quantity": 1,
        "default_location_id": locations["fridge"],
        "predicted_days": {locations["fridge"]: 8, locations["freezer"]: 90},
        "variants": [],
        "needs_variant": False,
        "pack_size": None,
    }
    assert len(body["foods"]) == len(load_catalog().foods)
    assert body["categories"][0] == {
        "key": "dairy",
        "name": {"de": "Milchprodukte & Eier", "en": "Dairy & eggs"},
        "tile_bg": "#E3EEF4",
        "tile_fg": "#2F5266",
        "icon": "milk",
        "shelf_life_days": {"fridge": 7, "freezer": 60, "pantry": 30},
        "date_kind": "best_before",
    }


async def test_the_catalog_suggests_the_types_of_flour(make_user: MakeUser) -> None:
    body = await catalog(await make_user("Anna"))

    flour = next(food for food in body["foods"] if food["key"] == "flour")
    assert flour["variants"] == ["405", "550", "630", "1050", "Tipo 00"]
    assert "Type 405" not in flour["aliases"]


async def test_the_catalog_asks_for_the_variety_of_spices_and_tea(make_user: MakeUser) -> None:
    body = await catalog(await make_user("Anna"))

    asking = {food["key"] for food in body["foods"] if food["needs_variant"]}
    assert asking == {"spices", "tea"}


async def test_a_new_household_sees_the_starter_set(make_user: MakeUser) -> None:
    anna = await make_user("Anna")

    body = await catalog(anna)

    assert body["frequent"] == [str(built_in_food_id(key)) for key in load_catalog().starter]


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("jogurt", "yogurt"),
        ("Joghurt", "yogurt"),
        ("yoghurt", "yogurt"),
        ("milk", "milk"),
        ("Milch", "milk"),
        ("mil", "milk"),
        ("kase in scheiben", "cheese_sliced"),
        ("apfel", "apples"),
        ("Möhren", "carrots"),
        ("hack", "minced_meat"),
        ("Schlagsahne", "cream"),
        ("Proteinpudding", "protein_pudding"),
        ("protein joghurt", "protein_yogurt"),
        ("Hüttenkäse", "cottage_cheese"),
        ("Gorgonzola", "blue_cheese"),
        ("MEERSALZSCHINKEN", "ham"),
        ("Meersalz", "salt"),
        ("BERT.GRILL OLIVEN.", "oil"),
        ("SUPREMA CALABRESE", "frozen_pizza"),
        ("Oliven", "olives"),
    ],
)
async def test_search_finds_both_languages_and_spellings(
    make_user: MakeUser, query: str, expected: str
) -> None:
    anna = await make_user("Anna")

    results = await search(anna, query)

    assert results[0] == expected


async def test_search_without_a_match_is_empty(make_user: MakeUser) -> None:
    anna = await make_user("Anna")

    assert await search(anna, "xqzv") == []


async def test_search_needs_a_query(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    household_id = await main_household(anna)

    response = await anna.get(f"/api/households/{household_id}/foods/search", params={"q": ""})

    assert response.status_code == 400


async def test_syncing_the_catalog_again_changes_nothing(settings: Settings) -> None:
    engine = create_async_engine(settings.database_url)
    query = text("select count(*), count(distinct id) from foods where key is not null")
    async with engine.connect() as connection:
        before = (await connection.execute(query)).one()

    await run_sync_foods(settings.database_url)

    async with engine.connect() as connection:
        after = (await connection.execute(query)).one()
        terms = await connection.scalar(text("select count(*) from food_terms"))
    await engine.dispose()
    assert tuple(after) == tuple(before) == (len(load_catalog().foods),) * 2
    assert terms and terms > len(load_catalog().foods) * 2


async def test_syncing_skips_a_custom_food_that_holds_a_new_built_in_id(
    make_user: MakeUser, settings: Settings
) -> None:
    """A custom food made before ids were checked may hold the id of a food a later catalog adds."""
    household_id = await main_household(await make_user("Anna"))
    squatted = built_in_food_id("tofu_smoked")
    catalog = load_catalog()
    newer = msgspec.structs.replace(
        catalog,
        foods=[*catalog.foods, msgspec.structs.replace(catalog.foods[0], key="tofu_smoked")],
    )
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as connection:
        await connection.execute(
            text(
                "insert into foods (id, household_id, name_de, name_en, short_de, short_en,"
                " aliases, category, location_kind, shelf_life_days, date_kind, off_categories)"
                " values (:id, :household, 'Tofu', 'Tofu', 'To', 'To', '{}', 'pantry', 'pantry',"
                " '{}', 'best_before', '{}')"
            ),
            {"id": squatted, "household": household_id},
        )

    async with AsyncSession(engine) as db, db.begin():
        await sync_foods(db, newer)

    async with engine.connect() as connection:
        row = (
            await connection.execute(
                text("select key, household_id::text, name_de from foods where id = :id"),
                {"id": squatted},
            )
        ).one()
    await engine.dispose()
    assert tuple(row) == (None, household_id, "Tofu")
