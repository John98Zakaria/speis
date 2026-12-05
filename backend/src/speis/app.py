import os

from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig, SQLAlchemyPlugin
from litestar import Litestar, Router, get
from litestar.di import NamedDependency, Provide
from litestar.openapi import OpenAPIConfig
from msgspec import Struct
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from speis.auth.origin import OriginCheck
from speis.auth.routes import AuthController, dev_login, me
from speis.auth.sessions import refresh_session_cookie, session_guard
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
        before_send_handler="autocommit_include_redirects",
        create_all=False,
    )
    public_handlers = [health, AuthController, *([dev_login] if settings.dev_login else [])]
    public_api = Router(path="/api", route_handlers=public_handlers)
    private_api = Router(path="/api", route_handlers=[me], guards=[session_guard(alchemy)])
    return Litestar(
        route_handlers=[public_api, private_api, frontend_router()],
        middleware=[OriginCheck(settings.public_url)],
        before_send=[refresh_session_cookie],
        plugins=[SQLAlchemyPlugin(config=alchemy), SpeisCLIPlugin()],
        dependencies={"settings": Provide(lambda: settings, sync_to_thread=False)},
        openapi_config=OpenAPIConfig(title="Speis", version="0.1.0", path="/api/schema"),
    )
