import asyncio
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from speis.config import Settings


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
