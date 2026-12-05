import os

from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig, SQLAlchemyPlugin
from litestar import Litestar, Router, get
from litestar.di import NamedDependency, Provide
from litestar.openapi import OpenAPIConfig
from msgspec import Struct
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from speis.cli import SpeisCLIPlugin
from speis.config import Settings, load_settings
from speis.web import frontend_router


class Health(Struct):
    status: str


@get("/health")
async def health(db_session: NamedDependency[AsyncSession]) -> Health:
    await db_session.execute(text("select 1"))
    return Health(status="ok")


def create_app(settings: Settings | None = None) -> Litestar:
    settings = settings or load_settings(os.environ)
    alchemy = SQLAlchemyAsyncConfig(
        connection_string=settings.database_url,
        before_send_handler="autocommit",
        create_all=False,
    )
    api = Router(path="/api", route_handlers=[health])
    return Litestar(
        route_handlers=[api, frontend_router()],
        plugins=[SQLAlchemyPlugin(config=alchemy), SpeisCLIPlugin()],
        dependencies={"settings": Provide(lambda: settings, sync_to_thread=False)},
        openapi_config=OpenAPIConfig(title="Speis", version="0.1.0", path="/api/schema"),
    )
