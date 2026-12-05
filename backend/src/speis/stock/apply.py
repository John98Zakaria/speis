"""The stock rules. Pure: no database, no framework. `frontend/src/data/apply.ts` mirrors
this file, and `shared/stock-cases.json` keeps the two equal."""

from collections.abc import Sequence
from datetime import date, datetime
from typing import Annotated
from uuid import UUID

from msgspec import Meta, Struct, structs

from speis.domain import DateKind, Level

MAX_UNITS = 999
Units = Annotated[int, Meta(ge=1, le=MAX_UNITS)]

LEVEL_ORDER: dict[Level, int] = {"low": 0, "half": 1, "full": 2}

VARIANT_LENGTH = 40
Variant = Annotated[str, Meta(max_length=VARIANT_LENGTH)]
"""A food's flavor or variety, such as "Schoko". Structs that read one from outside normalize it
in `__post_init__`, so inside it has one space between words and is never empty."""


def normalize_variant(text: str | None) -> str | None:
    """A variant as it is stored and compared: one space between words, and None for no text."""
    return None if text is None else " ".join(text.split()) or None


class LotKey(Struct, frozen=True):
    """`variant` defaults to None for keys stored before lots had one."""

    food_id: UUID
    location_id: UUID
    expires_on: date | None
    variant: Variant | None = None

    def __post_init__(self) -> None:
        structs.force_setattr(self, "variant", normalize_variant(self.variant))


class Lot(Struct, frozen=True, kw_only=True):
    """All units of one food and variant in one location with one expiry date. `level` and
    `opened_on` describe the opened unit, if there is one. `estimated` is true while nobody typed
    the date: it came from a prediction."""

    food_id: UUID
    location_id: UUID
    expires_on: date | None
    variant: Variant | None = None
    units: int
    level: Level
    date_kind: DateKind
    opened_on: date | None
    needs_review: bool
    estimated: bool
    added_by: UUID | None
    added_at: datetime
    last_confirmed_at: datetime
    last_confirmed_by: UUID | None

    @property
    def key(self) -> LotKey:
        return LotKey(self.food_id, self.location_id, self.expires_on, self.variant)


class Add(Struct, tag="add", kw_only=True):
    """`estimated` says the phone predicted `expires_on` instead of someone typing it."""

    id: UUID
    occurred_at: datetime
    food_id: UUID
    location_id: UUID
    expires_on: date | None
    date_kind: DateKind
    units: Units = 1
    estimated: bool = False
    variant: Variant | None = None

    def __post_init__(self) -> None:
        structs.force_setattr(self, "variant", normalize_variant(self.variant))


class UseUp(Struct, tag="use_up", kw_only=True):
    """Eaten. Removes at most the units that exist; the opened unit goes first."""

    id: UUID
    occurred_at: datetime
    lot: LotKey
    units: Units = 1


class Discard(Struct, tag="discard", kw_only=True):
    """Thrown away. Same rules as `use_up`."""

    id: UUID
    occurred_at: datetime
    lot: LotKey
    units: Units = 1


class Gone(Struct, tag="gone", kw_only=True):
    """Gone, and nobody said how: neither eaten nor thrown away. Same rules as `use_up`."""

    id: UUID
    occurred_at: datetime
    lot: LotKey
    units: Units = 1


class SetLevel(Struct, tag="set_level", kw_only=True):
    id: UUID
    occurred_at: datetime
    lot: LotKey
    level: Level


class Open(Struct, tag="open", kw_only=True):
    """Marks one unit opened. With `opened_expires_on` earlier than the lot's date, that unit
    splits off into its own lot with the earlier date."""

    id: UUID
    occurred_at: datetime
    lot: LotKey
    opened_expires_on: date | None = None


class Freeze(Struct, tag="freeze", kw_only=True):
    """Moves units to a freezer with a new best-before date. `units` None freezes the lot."""

    id: UUID
    occurred_at: datetime
    lot: LotKey
    to_location_id: UUID
    expires_on: date | None
    units: Units | None = None


class Move(Struct, tag="move", kw_only=True):
    id: UUID
    occurred_at: datetime
    lot: LotKey
    to_location_id: UUID
    units: Units | None = None


class SetExpiry(Struct, tag="set_expiry", kw_only=True):
    """A date someone read off the package, or with `estimated` a new guess such as "still fine,
    check again in two days"."""

    id: UUID
    occurred_at: datetime
    lot: LotKey
    expires_on: date | None
    date_kind: DateKind
    estimated: bool = False


class Confirm(Struct, tag="confirm", kw_only=True):
    """Still here: the fridge check saw it."""

    id: UUID
    occurred_at: datetime
    lot: LotKey


class SetVariant(Struct, tag="set_variant", kw_only=True):
    """Names the lot's variant, or with None takes it away. Into a lot with that key it merges."""

    id: UUID
    occurred_at: datetime
    lot: LotKey
    variant: Variant | None

    def __post_init__(self) -> None:
        structs.force_setattr(self, "variant", normalize_variant(self.variant))


LotCommand = (
    Add
    | UseUp
    | Discard
    | Gone
    | SetLevel
    | Open
    | Freeze
    | Move
    | SetExpiry
    | Confirm
    | SetVariant
)


class Outcome(Struct, frozen=True):
    stock: list[Lot]
    units: int


def touched_keys(command: LotCommand) -> list[LotKey]:
    """Every lot key `apply` may read or write for this command."""
    match command:
        case Add():
            return [
                LotKey(command.food_id, command.location_id, command.expires_on, command.variant)
            ]
        case Move() | Freeze():
            expires_on = (
                command.expires_on if isinstance(command, Freeze) else command.lot.expires_on
            )
            return [
                command.lot,
                structs.replace(
                    command.lot, location_id=command.to_location_id, expires_on=expires_on
                ),
            ]
        case SetExpiry():
            return [command.lot, structs.replace(command.lot, expires_on=command.expires_on)]
        case Open() if command.opened_expires_on is not None:
            return [command.lot, structs.replace(command.lot, expires_on=command.opened_expires_on)]
        case SetVariant():
            return [command.lot, structs.replace(command.lot, variant=command.variant)]
        case _:
            return [command.lot]


def merge(existing: Lot, incoming: Lot) -> Lot:
    """Two lots with one key become one: the sum of units, the emptier opened unit, the stricter
    date kind, a typed date over an estimate, the first add, and the latest confirmation."""
    first = incoming if incoming.added_at < existing.added_at else existing
    last = incoming if incoming.last_confirmed_at > existing.last_confirmed_at else existing
    opened = [day for day in (existing.opened_on, incoming.opened_on) if day is not None]
    return structs.replace(
        existing,
        units=existing.units + incoming.units,
        level=min(existing.level, incoming.level, key=LEVEL_ORDER.__getitem__),
        date_kind="use_by"
        if "use_by" in (existing.date_kind, incoming.date_kind)
        else "best_before",
        opened_on=min(opened) if opened else None,
        needs_review=existing.needs_review or incoming.needs_review,
        estimated=existing.estimated and incoming.estimated,
        added_by=first.added_by,
        added_at=first.added_at,
        last_confirmed_at=last.last_confirmed_at,
        last_confirmed_by=last.last_confirmed_by,
    )


def _put(stock: dict[LotKey, Lot], lot: Lot) -> None:
    existing = stock.get(lot.key)
    stock[lot.key] = lot if existing is None else merge(existing, lot)


def _take(stock: dict[LotKey, Lot], lot: Lot, units: int) -> Lot:
    """Removes `units` from `lot` and returns them as a lot of their own. Taking part of a lot
    takes sealed units and leaves the opened one behind."""
    if units >= lot.units:
        del stock[lot.key]
        return lot
    stock[lot.key] = structs.replace(lot, units=lot.units - units)
    return structs.replace(lot, units=units, level="full", opened_on=None)


def apply(
    lots: Sequence[Lot], command: LotCommand, actor: UUID, *, needs_review: bool = False
) -> Outcome:
    """The stock after `command`. Commands written against an older stock are clamped, never
    refused, so phones that sync in any order end with the same stock."""
    stock = {lot.key: lot for lot in lots}
    today = command.occurred_at.date()

    if isinstance(command, Add):
        _put(
            stock,
            Lot(
                food_id=command.food_id,
                location_id=command.location_id,
                expires_on=command.expires_on,
                variant=command.variant,
                units=command.units,
                level="full",
                date_kind=command.date_kind,
                opened_on=None,
                needs_review=needs_review,
                estimated=command.estimated,
                added_by=actor,
                added_at=command.occurred_at,
                last_confirmed_at=command.occurred_at,
                last_confirmed_by=actor,
            ),
        )
        return Outcome(list(stock.values()), command.units)

    lot = stock.get(command.lot)
    if lot is None:
        return Outcome(list(stock.values()), 0)

    match command:
        case UseUp() | Discard() | Gone():
            removed = min(command.units, lot.units)
            if removed == lot.units:
                del stock[lot.key]
            else:
                stock[lot.key] = structs.replace(
                    lot, units=lot.units - removed, level="full", opened_on=None
                )
            return Outcome(list(stock.values()), removed)
        case SetLevel():
            opened_on = lot.opened_on or (today if command.level != "full" else None)
            stock[lot.key] = structs.replace(lot, level=command.level, opened_on=opened_on)
            return Outcome(list(stock.values()), 1)
        case Open():
            new_date = command.opened_expires_on
            if new_date is None or (lot.expires_on is not None and new_date >= lot.expires_on):
                stock[lot.key] = structs.replace(lot, opened_on=lot.opened_on or today)
                return Outcome(list(stock.values()), 1)
            opened = lot.opened_on or today
            del stock[lot.key]
            if lot.units > 1:
                stock[lot.key] = structs.replace(
                    lot, units=lot.units - 1, level="full", opened_on=None
                )
            _put(
                stock,
                structs.replace(
                    lot, units=1, expires_on=new_date, opened_on=opened, estimated=True
                ),
            )
            return Outcome(list(stock.values()), 1)
        case Move() | Freeze():
            target = touched_keys(command)[1]
            if target == lot.key:
                return Outcome(list(stock.values()), 0)
            units = lot.units if command.units is None else min(command.units, lot.units)
            taken = _take(stock, lot, units)
            if isinstance(command, Freeze):
                taken = structs.replace(
                    taken, expires_on=command.expires_on, date_kind="best_before", estimated=True
                )
            _put(stock, structs.replace(taken, location_id=command.to_location_id))
            return Outcome(list(stock.values()), units)
        case SetExpiry():
            del stock[lot.key]
            _put(
                stock,
                structs.replace(
                    lot,
                    expires_on=command.expires_on,
                    date_kind=command.date_kind,
                    needs_review=False,
                    estimated=command.estimated,
                ),
            )
            return Outcome(list(stock.values()), lot.units)
        case Confirm():
            stock[lot.key] = structs.replace(
                lot, last_confirmed_at=command.occurred_at, last_confirmed_by=actor
            )
            return Outcome(list(stock.values()), lot.units)
        case SetVariant():
            if command.variant == lot.variant:
                return Outcome(list(stock.values()), 0)
            del stock[lot.key]
            _put(stock, structs.replace(lot, variant=command.variant))
            return Outcome(list(stock.values()), lot.units)
