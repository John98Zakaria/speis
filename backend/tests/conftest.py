import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from litestar.testing import AsyncTestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from speis.app import create_app
from speis.config import Settings

PUBLIC_URL = "https://speis.test"


@pytest.fixture(scope="session")
def settings() -> Settings:
    return Settings(
        database_url=os.environ["TEST_DATABASE_URL"],
        public_url=PUBLIC_URL,
        google_client_id="test-client-id",
        google_client_secret="test-client-secret",
        cookie_secret=b"test-cookie-secret-with-32-bytes",
    )


@pytest.fixture(scope="session", autouse=True)
def migrated_database(settings: Settings) -> None:
    config = Config(Path(__file__).parents[1] / "alembic.ini")
    config.attributes["database_url"] = settings.database_url
    config.attributes["configure_logging"] = False
    command.downgrade(config, "base")
    command.upgrade(config, "head")


@pytest.fixture(autouse=True)
async def empty_tables(settings: Settings) -> None:
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as connection:
        await connection.execute(text("truncate users, sessions"))
    await engine.dispose()


@pytest.fixture
async def client(settings: Settings) -> AsyncIterator[AsyncTestClient]:
    async with AsyncTestClient(app=create_app(settings), base_url=PUBLIC_URL) as client:
        yield client
