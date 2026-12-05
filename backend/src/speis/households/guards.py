from typing import Any
from uuid import UUID

from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig
from litestar import Request
from litestar.connection import ASGIConnection
from litestar.datastructures import State
from litestar.exceptions import NotFoundException, PermissionDeniedException
from litestar.handlers import BaseRouteHandler
from litestar.types import Guard

from speis.db.models import Membership, User
from speis.households.service import find_membership

_MEMBERSHIP = "speis_membership"


def membership_guard(alchemy: SQLAlchemyAsyncConfig) -> Guard:
    """Answers 404 for a household the caller is not a member of, so it does not reveal it."""

    async def require_membership(
        connection: ASGIConnection[Any, User, Any, Any], _: BaseRouteHandler
    ) -> None:
        household_id = connection.path_params["household_id"]
        if not isinstance(household_id, UUID):
            raise NotFoundException()
        db = alchemy.provide_session(connection.app.state, connection.scope)
        membership = await find_membership(db, connection.user.id, household_id)
        if membership is None:
            raise NotFoundException()
        connection.state[_MEMBERSHIP] = membership

    return require_membership


async def require_owner(
    connection: ASGIConnection[Any, Any, Any, Any], _: BaseRouteHandler
) -> None:
    if connection.state[_MEMBERSHIP].role != "owner":
        raise PermissionDeniedException("Only an owner can do this")


def provide_membership(request: Request[User, Any, State]) -> Membership:
    return request.state[_MEMBERSHIP]
