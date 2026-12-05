import hashlib
from datetime import date, datetime, time, timedelta
from typing import Annotated, Any, cast
from uuid import UUID
from zoneinfo import ZoneInfo

import msgspec
from litestar import Controller, Request, Response, get, post
from litestar.datastructures import State
from litestar.di import NamedDependency
from litestar.params import FromPath, JSONBody, QueryParameter
from msgspec import Meta, Struct
from sqlalchemy import Date, and_, func, select
from sqlalchemy import cast as sql_cast
from sqlalchemy.ext.asyncio import AsyncSession

from speis.db.models import EventRow, Household, LotRow, ShoppingEntryRow, User
from speis.stock.apply import Lot
from speis.stock.commands import Command, CommandKind, CommandResult
from speis.stock.service import LOT_FIELDS, SHOPPING_FIELDS, ShoppingEntry, run_commands

MAX_COMMANDS = 500
RESCUE_WINDOW_DAYS = 3


class Stock(Struct):
    lots: list[Lot]
    shopping: list[ShoppingEntry]


class EventOut(Struct):
    id: UUID
    kind: CommandKind
    user_id: UUID | None
    occurred_at: datetime
    recorded_at: datetime
    food_id: UUID | None
    units: int
    undone: bool
    command: Command


class EventPage(Struct):
    events: list[EventOut]
    next_before: UUID | None


class Tally(Struct):
    eaten: int
    frozen: int
    thrown_away: int


class Stats(Struct):
    rescued_this_week: int
    this_month: Tally
    last_month: Tally


async def load_stock(db: AsyncSession, household_id: UUID) -> Stock:
    lots = await db.execute(
        select(*(getattr(LotRow, name) for name in LOT_FIELDS))
        .where(LotRow.household_id == household_id)
        .order_by(LotRow.expires_on.asc().nulls_last(), LotRow.added_at)
    )
    entries = await db.execute(
        select(*(getattr(ShoppingEntryRow, name) for name in SHOPPING_FIELDS))
        .where(ShoppingEntryRow.household_id == household_id)
        .order_by(ShoppingEntryRow.added_at)
    )
    return Stock(
        lots=[Lot(**row._mapping) for row in lots],
        shopping=[ShoppingEntry(**row._mapping) for row in entries],
    )


async def _tally(db: AsyncSession, household_id: UUID, start: datetime, end: datetime) -> Tally:
    rows = await db.execute(
        select(EventRow.kind, func.coalesce(func.sum(EventRow.units), 0))
        .where(
            EventRow.household_id == household_id,
            EventRow.undone_by.is_(None),
            EventRow.kind.in_(("use_up", "freeze", "discard")),
            EventRow.occurred_at >= start,
            EventRow.occurred_at < end,
        )
        .group_by(EventRow.kind)
    )
    totals: dict[str, int] = {kind: int(total) for kind, total in rows.all()}
    return Tally(
        eaten=totals.get("use_up", 0),
        frozen=totals.get("freeze", 0),
        thrown_away=totals.get("discard", 0),
    )


def _month_start(day: date) -> date:
    return day.replace(day=1)


class StockController(Controller):
    path = ""

    @post("/commands", status_code=200)
    async def commands(
        self,
        household_id: FromPath[UUID],
        data: JSONBody[Annotated[list[Command], Meta(max_length=MAX_COMMANDS)]],
        request: Request[User, Any, State],
        db_session: NamedDependency[AsyncSession],
    ) -> list[CommandResult]:
        return await run_commands(db_session, household_id, request.user.id, data)

    @get("/stock")
    async def stock(
        self,
        household_id: FromPath[UUID],
        request: Request[User, Any, State],
        db_session: NamedDependency[AsyncSession],
    ) -> Response[Stock]:
        """Every lot and shopping entry. Send the last ETag as If-None-Match to get a 304."""
        stock = await load_stock(db_session, household_id)
        digest = hashlib.sha256(msgspec.json.encode(stock)).hexdigest()[:32]
        headers = {"etag": f'"{digest}"', "cache-control": "no-cache"}
        if request.headers.get("if-none-match") == headers["etag"]:
            return Response(cast(Stock, None), status_code=304, headers=headers)
        return Response(stock, headers=headers)

    @get("/events")
    async def events(
        self,
        household_id: FromPath[UUID],
        db_session: NamedDependency[AsyncSession],
        food_id: Annotated[UUID | None, QueryParameter()] = None,
        before: Annotated[UUID | None, QueryParameter()] = None,
        limit: Annotated[int, QueryParameter(ge=1, le=200)] = 50,
    ) -> EventPage:
        statement = select(EventRow).where(EventRow.household_id == household_id)
        if food_id is not None:
            statement = statement.where(EventRow.food_id == food_id)
        if before is not None:
            cursor = (
                select(EventRow.seq)
                .where(EventRow.id == before, EventRow.household_id == household_id)
                .scalar_subquery()
            )
            statement = statement.where(EventRow.seq < cursor)
        rows = list(await db_session.scalars(statement.order_by(EventRow.seq.desc()).limit(limit)))
        return EventPage(
            events=[
                EventOut(
                    id=row.id,
                    kind=row.kind,  # type: ignore[arg-type]
                    user_id=row.user_id,
                    occurred_at=row.occurred_at,
                    recorded_at=row.recorded_at,
                    food_id=row.food_id,
                    units=row.units,
                    undone=row.undone_by is not None,
                    command=msgspec.convert(row.payload["command"], Command),  # type: ignore[arg-type]
                )
                for row in rows
            ],
            next_before=rows[-1].id if len(rows) == limit else None,
        )

    @get("/stats")
    async def stats(
        self, household_id: FromPath[UUID], db_session: NamedDependency[AsyncSession]
    ) -> Stats:
        household = await db_session.get_one(Household, household_id)
        zone = ZoneInfo(household.timezone)
        today = datetime.now(zone).date()
        week_start = today - timedelta(days=today.weekday())

        def at(day: date) -> datetime:
            return datetime.combine(day, time(), zone)

        local_day = sql_cast(func.timezone(household.timezone, EventRow.occurred_at), Date)
        rescued = await db_session.scalar(
            select(func.coalesce(func.sum(EventRow.units), 0)).where(
                and_(
                    EventRow.household_id == household_id,
                    EventRow.kind == "use_up",
                    EventRow.undone_by.is_(None),
                    EventRow.occurred_at >= at(week_start),
                    EventRow.lot_expires_on.is_not(None),
                    EventRow.lot_expires_on - local_day <= RESCUE_WINDOW_DAYS,
                )
            )
        )
        this_month = _month_start(today)
        last_month = _month_start(this_month - timedelta(days=1))
        return Stats(
            rescued_this_week=int(rescued or 0),
            this_month=await _tally(
                db_session, household_id, at(this_month), at(today) + timedelta(days=1)
            ),
            last_month=await _tally(db_session, household_id, at(last_month), at(this_month)),
        )
