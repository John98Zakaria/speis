import asyncio
import os

import click
from click import Group
from litestar.plugins import CLIPluginProtocol
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from speis.foods.catalog import load_catalog
from speis.foods.sync import sync_foods


async def run_sync_foods(database_url: str) -> int:
    engine = create_async_engine(database_url)
    try:
        async with async_sessionmaker(engine)() as db, db.begin():
            return await sync_foods(db, load_catalog())
    finally:
        await engine.dispose()


class SpeisCLIPlugin(CLIPluginProtocol):
    def on_cli_init(self, cli: Group) -> None:
        @cli.group(help="Speis maintenance commands")
        def speis() -> None:
            pass

        @speis.command(name="sync-foods", help="Sync the built-in food catalog into the database")
        def sync_foods_command() -> None:
            count = asyncio.run(run_sync_foods(os.environ["DATABASE_URL"]))
            click.echo(f"Synced {count} built-in foods")
