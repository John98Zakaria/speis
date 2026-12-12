import asyncio
from pathlib import Path
from typing import Any
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from speis.cli import run_sync_foods
from speis.config import Settings
from speis.foods.catalog import built_in_food_id
from tests.conftest import MakeUser
from tests.stock_helpers import Home
from tests.stock_helpers import command as stock_command


def alembic_config(settings: Settings) -> Config:
    config = Config(Path(__file__).parents[1] / "alembic.ini")
    config.attributes["database_url"] = settings.database_url
    config.attributes["configure_logging"] = False
    return config


async def test_existing_users_get_a_main_household(settings: Settings) -> None:
    config = alembic_config(settings)
    await asyncio.to_thread(command.downgrade, config, "c7f87d2d2ddf")
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as connection:
        await connection.execute(
            text(
                "insert into users (id, google_sub, email, display_name, locale) values"
                " (gen_random_uuid(), 'dev:old', 'old@dev.localhost', 'Old Dev', 'en')"
            )
        )
    await asyncio.to_thread(command.upgrade, config, "head")
    async with engine.connect() as connection:
        rows = await connection.execute(
            text(
                "select h.name, l.name, m.role from users u"
                " join households h on h.id = u.main_household_id"
                " join memberships m on m.user_id = u.id and m.household_id = h.id"
                " join locations l on l.household_id = h.id order by l.sort_order"
            )
        )
        assert [tuple(row) for row in rows] == [
            ("Old's household", "Fridge", "owner"),
            ("Old's household", "Freezer", "owner"),
            ("Old's household", "Pantry", "owner"),
        ]
    await engine.dispose()


async def test_existing_users_skip_the_welcome_steps(settings: Settings) -> None:
    config = alembic_config(settings)
    await asyncio.to_thread(command.downgrade, config, "4c2e8a1f6b90")
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as connection:
        await connection.execute(
            text(
                "insert into households (id, name) values"
                " ('00000000-0000-0000-0000-0000000000a1', 'Old')"
            )
        )
        await connection.execute(
            text(
                "insert into users (id, google_sub, email, display_name, locale,"
                " main_household_id) values ('00000000-0000-0000-0000-0000000000b1',"
                " 'dev:older', 'older@dev.localhost', 'Older', 'en',"
                " '00000000-0000-0000-0000-0000000000a1')"
            )
        )
        await connection.execute(
            text(
                "insert into memberships (user_id, household_id, role, notify_expiry) values"
                " ('00000000-0000-0000-0000-0000000000b1',"
                " '00000000-0000-0000-0000-0000000000a1', 'owner', true)"
            )
        )
    await asyncio.to_thread(command.upgrade, config, "head")
    async with engine.connect() as connection:
        row = (
            await connection.execute(
                text(
                    "select onboarded_at = created_at, digest_time::text from users"
                    " where google_sub = 'dev:older'"
                )
            )
        ).one()
        assert tuple(row) == (True, "08:00:00")
    await engine.dispose()


async def test_staple_flags_become_minimum_quantities_and_back(settings: Settings) -> None:
    config = alembic_config(settings)
    milk, cream = built_in_food_id("milk"), built_in_food_id("cream")
    engine = create_async_engine(settings.database_url)

    async def habits(column: str) -> dict[Any, Any]:
        async with engine.connect() as connection:
            rows = await connection.execute(text(f"select food_id, {column} from food_habits"))
            return {food_id: value for food_id, value in rows}

    await asyncio.to_thread(command.downgrade, config, "3c7e9a1b5d42")
    async with engine.begin() as connection:
        await connection.execute(
            text(
                "insert into households (id, name) values"
                " ('00000000-0000-0000-0000-0000000000a2', 'Staples')"
            )
        )
        await connection.execute(
            text(
                "insert into food_habits (household_id, food_id, staple) values"
                " ('00000000-0000-0000-0000-0000000000a2', :milk, true),"
                " ('00000000-0000-0000-0000-0000000000a2', :cream, false)"
            ),
            {"milk": milk, "cream": cream},
        )
    await asyncio.to_thread(command.upgrade, config, "head")
    upgraded = await habits("min_quantity")
    await asyncio.to_thread(command.downgrade, config, "3c7e9a1b5d42")
    downgraded = await habits("staple")
    await asyncio.to_thread(command.upgrade, config, "head")
    await engine.dispose()

    assert upgraded == {milk: 1, cream: 0}
    assert downgraded == {milk: True, cream: False}


async def test_the_models_match_the_migrations(settings: Settings) -> None:
    config = alembic_config(settings)
    await asyncio.to_thread(command.upgrade, config, "head")
    await asyncio.to_thread(command.check, config)


async def test_joined_members_get_the_reminder(settings: Settings) -> None:
    config = alembic_config(settings)
    await asyncio.to_thread(command.downgrade, config, "6d1f4b8e2a93")
    engine = create_async_engine(settings.database_url)
    household, owner, joined = (
        "00000000-0000-0000-0000-0000000000a3",
        "00000000-0000-0000-0000-0000000000b3",
        "00000000-0000-0000-0000-0000000000b4",
    )
    async with engine.begin() as connection:
        await connection.execute(
            text("insert into households (id, name) values (:h, 'Shared')"), {"h": household}
        )
        for user, sub in ((owner, "dev:owner"), (joined, "dev:joined")):
            await connection.execute(
                text(
                    "insert into users (id, google_sub, email, display_name, locale,"
                    " main_household_id) values (:u, :sub, :sub, 'Someone', 'en', :h)"
                ),
                {"u": user, "sub": sub, "h": household},
            )
        await connection.execute(
            text(
                "insert into memberships (user_id, household_id, role, notify_expiry) values"
                " (:owner, :h, 'owner', false), (:joined, :h, 'member', false)"
            ),
            {"owner": owner, "joined": joined, "h": household},
        )
    await asyncio.to_thread(command.upgrade, config, "head")
    async with engine.connect() as connection:
        rows = await connection.execute(
            text("select role, notify_expiry from memberships where household_id = :h"),
            {"h": household},
        )
        assert sorted(tuple(row) for row in rows) == [("member", True), ("owner", False)]
    await engine.dispose()


async def test_existing_links_keep_who_linked_them_and_count_as_chosen(settings: Settings) -> None:
    config = alembic_config(settings)
    household, anna = "00000000-0000-0000-0000-0000000000a3", "00000000-0000-0000-0000-0000000000b3"
    milk = built_in_food_id("milk")
    await asyncio.to_thread(command.downgrade, config, "2f7a9c3e5b18")
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as connection:
        await connection.execute(
            text("insert into households (id, name) values (:h, 'Links')"), {"h": household}
        )
        await connection.execute(
            text(
                "insert into users (id, google_sub, email, display_name, locale,"
                " main_household_id) values (:u, 'dev:links', 'links@dev.localhost', 'Links',"
                " 'en', :h)"
            ),
            {"u": anna, "h": household},
        )
        await connection.execute(
            text(
                "insert into memberships (user_id, household_id, role, notify_expiry)"
                " values (:u, :h, 'owner', true)"
            ),
            {"u": anna, "h": household},
        )
        await connection.execute(
            text(
                "insert into receipt_aliases (household_id, text, food_id) values"
                " (:h, 'H-MILCH', :milk), (:h, 'TRAGETASCHE', null)"
            ),
            {"h": household, "milk": milk},
        )
        await connection.execute(
            text(
                "insert into events (id, household_id, user_id, source, kind, payload,"
                " occurred_at) values (gen_random_uuid(), :h, :u, 'app', 'link_receipt_text',"
                " jsonb_build_object('command', jsonb_build_object('text', 'H-MILCH')),"
                " '2026-11-02T10:00:00Z')"
            ),
            {"h": household, "u": anna},
        )
    await asyncio.to_thread(command.upgrade, config, "head")
    async with engine.connect() as connection:
        rows = await connection.execute(
            text(
                "select text, name, linked_by::text, linked_at = '2026-11-02T10:00:00Z', picked"
                " from receipt_aliases where household_id = :h order by text"
            ),
            {"h": household},
        )
        assert [tuple(row) for row in rows] == [
            ("H-MILCH", "H-MILCH", anna, True, True),
            ("TRAGETASCHE", "TRAGETASCHE", None, False, True),
        ]
    await engine.dispose()


async def test_old_aldi_links_are_named_by_their_variety_not_their_number(
    settings: Settings,
) -> None:
    config = alembic_config(settings)
    household = "00000000-0000-0000-0000-0000000000a4"
    ham, milk = built_in_food_id("ham"), built_in_food_id("milk")
    await asyncio.to_thread(command.downgrade, config, "2f7a9c3e5b18")
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as connection:
        await connection.execute(
            text("insert into households (id, name) values (:h, 'Aldi')"), {"h": household}
        )
        await connection.execute(
            text(
                "insert into receipt_aliases (household_id, text, food_id, variant) values"
                " (:h, 'ALDI 317329', :ham, 'MEERSALZSCHINKEN'), (:h, 'ALDI 665935', null, null),"
                " (:h, 'H-MILCH', :milk, 'Fettarm')"
            ),
            {"h": household, "ham": ham, "milk": milk},
        )
    await asyncio.to_thread(command.upgrade, config, "head")
    async with engine.connect() as connection:
        rows = await connection.execute(
            text(
                "select text, name, store from receipt_aliases where household_id = :h"
                " order by text"
            ),
            {"h": household},
        )
        assert [tuple(row) for row in rows] == [
            ("ALDI 317329", "MEERSALZSCHINKEN", "aldi"),
            ("ALDI 665935", None, "aldi"),
            ("H-MILCH", "H-MILCH", None),
        ]
    await engine.dispose()


async def test_catalog_promotion_preserves_stock_shopping_and_undo(
    make_user: MakeUser, settings: Settings
) -> None:
    config = alembic_config(settings)
    await asyncio.to_thread(command.downgrade, config, "8c4f2b6e1d07")
    home = await Home.of(await make_user("Anna"))
    target = str(built_in_food_id("spaghetti"))
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as conn:
        # A pre-upgrade installation has never synchronized the new catalog.
        await conn.execute(text("delete from foods where id = :id"), {"id": target})
    custom = stock_command(
        "create_food", name="Spaghetti", category="pantry", location_kind="pantry"
    )
    old = custom["id"]
    add = home.add(old, units=3)
    results = await home.send(
        custom,
        add,
        stock_command("shopping_add", food_id=old, quantity=2),
        stock_command("link_barcode", barcode="4006381333931", food_id=old),
        stock_command(
            "save_recipe",
            recipe_id=str(uuid4()),
            name="Dinner",
            servings=2,
            ingredients=[{"food_id": old, "amount": "200 g"}],
        ),
        stock_command("link_receipt_text", text="PASTA", food_id=old),
    )
    assert all(r["status"] == "applied" for r in results)

    await asyncio.to_thread(command.upgrade, config, "head")
    await run_sync_foods(settings.database_url)

    assert [(lot["food_id"], lot["units"]) for lot in await home.lots()] == [(target, 3)]
    assert [(row["food_id"], row["quantity"]) for row in await home.shopping()] == [(target, 2)]
    async with engine.connect() as conn:
        for table in ("receipt_aliases", "barcode_aliases", "food_habits", "recipe_ingredients"):
            assert str(await conn.scalar(text(f"select food_id from {table}"))) == target
        assert not await conn.scalar(text("select 1 from foods where id = :id"), {"id": old})
        event = (
            await conn.execute(
                text("select food_id, payload from events where id = :id"), {"id": old}
            )
        ).one()
        assert str(event.food_id) == target
        assert event.payload["command"]["id"] == old
    await engine.dispose()
    assert (await home.send(stock_command("undo", event_id=add["id"])))[0]["status"] == "applied"
    assert await home.lots() == []


async def test_food_categories_migration_downgrades_foods_and_events(
    make_user: MakeUser, settings: Settings
) -> None:
    config = alembic_config(settings)
    home = await Home.of(await make_user("Anna"))
    create_cat = stock_command("create_category", name="Reiseproviant")
    custom_food = stock_command(
        "create_food", name="Reisemix", category=create_cat["id"], location_kind="pantry"
    )
    cake_food = stock_command(
        "create_food", name="Apfelstrudel", category="cake", location_kind="pantry"
    )
    results = await home.send(create_cat, custom_food, cake_food)
    assert all(r["status"] == "applied" for r in results)

    await asyncio.to_thread(command.downgrade, config, "d34c09be12af")
    engine = create_async_engine(settings.database_url)
    async with engine.connect() as conn:
        categories = (
            await conn.execute(
                text("select id::text, category from foods where id in (:a, :b)"),
                {"a": custom_food["id"], "b": cake_food["id"]},
            )
        ).all()
        assert dict(categories) == {custom_food["id"]: "pantry", cake_food["id"]: "pantry"}
        assert (
            await conn.scalar(text("select count(*) from events where kind = 'create_category'"))
            == 0
        )
        event_cats = (
            await conn.execute(
                text(
                    "select id::text, payload->'command'->>'category'"
                    " from events where id in (:a, :b)"
                ),
                {"a": custom_food["id"], "b": cake_food["id"]},
            )
        ).all()
        assert dict(event_cats) == {custom_food["id"]: "pantry", cake_food["id"]: "pantry"}
        assert await conn.scalar(text("select to_regclass('public.food_categories')")) is None
    await engine.dispose()

    await asyncio.to_thread(command.upgrade, config, "head")


async def test_unique_categories_merge_existing_foods_and_keep_offline_keys(
    make_user: MakeUser, settings: Settings
) -> None:
    config = alembic_config(settings)
    home = await Home.of(await make_user("Anna"))
    categories = [stock_command("create_category", name=n) for n in ("Camping", "Festival")]
    foods = [
        stock_command("create_food", name=n, category=c["id"], location_kind="pantry")
        for c, n in zip(categories, ("Mix", "Crackers"), strict=True)
    ]
    assert all(r["status"] == "applied" for r in await home.send(*categories, *foods))
    await asyncio.to_thread(command.downgrade, config, "a54d1ef367bc")
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as conn:
        await conn.execute(
            text("update food_categories set name = 'camping' where name = 'Festival'")
        )
        await conn.execute(
            text("""
            update events set payload = jsonb_set(payload, '{command,name}', '"camping"'::jsonb)
            where kind = 'create_category' and payload->'command'->>'name' = 'Festival'
        """)
        )
    await engine.dispose()
    await asyncio.to_thread(command.upgrade, config, "head")
    keep, retired = sorted(c["id"] for c in categories)
    later = stock_command("create_food", name="Trail bar", category=retired, location_kind="pantry")
    assert (await home.send(later))[0]["status"] == "applied"
    body = (await home.client.get(f"/api/households/{home.id}/foods")).json()
    assert [c["key"] for c in body["categories"] if c["name"]["en"].lower() == "camping"] == [keep]
    by_id = {food["id"]: food for food in body["foods"]}
    assert all(by_id[f["id"]]["category"] == keep for f in [*foods, later])
