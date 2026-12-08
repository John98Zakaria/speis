"""What the daily reminder says, decided from a household's lots alone."""

from collections.abc import Sequence
from datetime import date, datetime, time, timedelta

from msgspec import Struct

from speis.domain import DateKind

# The same rule as `UNSURE_AFTER_DAYS` in the frontend: a lot nobody confirmed for longer is
# unsure on Inventory.
UNSURE_AFTER = timedelta(days=21)
MIN_UNSURE = 3
UNSURE_EVERY = timedelta(days=7)
# A reminder goes out from the person's time until this much later, and a day whose window
# passed without one stays quiet.
WINDOW = timedelta(hours=3)


class DigestLot(Struct, frozen=True):
    # The food's name in the recipient's language.
    name: str
    expires_on: date | None
    date_kind: DateKind
    # The household-local day of the lot's last confirmation.
    confirmed_on: date


class Expiring(Struct, frozen=True, tag=True):
    """Lots that are overdue or expire today or tomorrow. `first` is the most urgent."""

    count: int
    first: str


class Unsure(Struct, frozen=True, tag=True):
    """Lots nobody has seen for longer than UNSURE_AFTER."""

    count: int


Digest = Expiring | Unsure


def _urgency(lot: DigestLot) -> tuple[bool, date | None]:
    return lot.date_kind != "use_by", lot.expires_on


def digest(lots: Sequence[DigestLot], today: date, unsure_nudged_on: date | None) -> Digest | None:
    """The most important thing to say today, or None for a day with nothing to say."""
    tomorrow = today + timedelta(days=1)
    expiring = sorted(
        (lot for lot in lots if lot.expires_on is not None and lot.expires_on <= tomorrow),
        key=_urgency,
    )
    if expiring:
        return Expiring(count=len(expiring), first=expiring[0].name)
    unsure = sum(1 for lot in lots if today - lot.confirmed_on > UNSURE_AFTER)
    nudged_lately = unsure_nudged_on is not None and today - unsure_nudged_on < UNSURE_EVERY
    if unsure >= MIN_UNSURE and not nudged_lately:
        return Unsure(count=unsure)
    return None


def due_slot(now_local: datetime, digest_time: time) -> date | None:
    """The local day whose reminder is due now: today's or, just after midnight, yesterday's,
    while `now_local` is less than WINDOW past that day's `digest_time`."""
    for day in (now_local.date(), now_local.date() - timedelta(days=1)):
        start = datetime.combine(day, digest_time, tzinfo=now_local.tzinfo)
        if start <= now_local < start + WINDOW:
            return day
    return None
