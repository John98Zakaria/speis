from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest

from speis.domain import DateKind, Locale
from speis.notifications.digest import Digest, DigestLot, Expiring, Unsure, digest, due_slot
from speis.notifications.text import TEXTS, render

TODAY = date(2026, 12, 8)
BERLIN = ZoneInfo("Europe/Berlin")


def lot(
    name: str = "Joghurt",
    *,
    expires_in: int | None = None,
    kind: DateKind = "best_before",
    seen_days_ago: int = 0,
) -> DigestLot:
    return DigestLot(
        name=name,
        expires_on=None if expires_in is None else TODAY + timedelta(days=expires_in),
        date_kind=kind,
        confirmed_on=TODAY - timedelta(days=seen_days_ago),
    )


def unsure_lots(count: int) -> list[DigestLot]:
    return [lot(f"Old {n}", seen_days_ago=22) for n in range(count)]


def test_lots_overdue_today_and_tomorrow_count_as_expiring() -> None:
    lots = [lot("A", expires_in=-3), lot("B", expires_in=0), lot("C", expires_in=1)]

    assert digest([*lots, lot("Later", expires_in=2), lot("Undated")], TODAY, None) == Expiring(
        count=3, first="A"
    )


def test_use_by_comes_before_best_before_then_the_earlier_date() -> None:
    lots = [
        lot("Joghurt", expires_in=-1, kind="best_before"),
        lot("Hähnchen", expires_in=1, kind="use_by"),
        lot("Hack", expires_in=0, kind="use_by"),
    ]

    assert digest(lots, TODAY, None) == Expiring(count=3, first="Hack")


def test_expiring_beats_unsure() -> None:
    assert digest([*unsure_lots(4), lot("Milch", expires_in=1)], TODAY, None) == Expiring(
        count=1, first="Milch"
    )


def test_three_unsure_lots_send_a_nudge() -> None:
    assert digest([*unsure_lots(3), lot("Fresh")], TODAY, None) == Unsure(count=3)


def test_a_lot_seen_exactly_three_weeks_ago_is_not_unsure() -> None:
    lots = [*unsure_lots(2), lot("Edge", seen_days_ago=21)]

    assert digest(lots, TODAY, None) is None


def test_fewer_than_three_unsure_lots_send_nothing() -> None:
    assert digest(unsure_lots(2), TODAY, None) is None


@pytest.mark.parametrize(("nudged_days_ago", "sends"), [(6, False), (7, True)])
def test_unsure_nudges_wait_a_week(nudged_days_ago: int, sends: bool) -> None:
    nudged_on = TODAY - timedelta(days=nudged_days_ago)

    assert (digest(unsure_lots(3), TODAY, nudged_on) is not None) is sends


def test_a_day_with_nothing_to_say_sends_nothing() -> None:
    assert digest([lot(expires_in=5)], TODAY, None) is None
    assert digest([], TODAY, None) is None


def at(day: date, hour: int, minute: int = 0, second: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute, second), tzinfo=BERLIN)


@pytest.mark.parametrize(
    ("now", "slot"),
    [
        (at(TODAY, 7, 59, 59), None),
        (at(TODAY, 8), TODAY),
        (at(TODAY, 10, 59, 59), TODAY),
        (at(TODAY, 11), None),
    ],
)
def test_a_reminder_is_due_for_three_hours_after_its_time(now: datetime, slot: date | None) -> None:
    assert due_slot(now, time(8)) == slot


def test_a_late_reminder_is_still_due_after_midnight() -> None:
    tomorrow = TODAY + timedelta(days=1)

    assert due_slot(at(tomorrow, 0, 30), time(23)) == TODAY
    assert due_slot(at(tomorrow, 2, 0), time(23)) is None
    assert due_slot(at(TODAY, 23, 30), time(23)) == TODAY


def test_both_languages_have_the_same_texts() -> None:
    assert TEXTS["de"].keys() == TEXTS["en"].keys()


@pytest.mark.parametrize(
    ("message", "locale", "text"),
    [
        (
            Expiring(count=3, first="Joghurt"),
            "en",
            ("Eat soon", "Joghurt and 2 more expire by tomorrow."),
        ),
        (
            Expiring(count=2, first="Joghurt"),
            "en",
            ("Eat soon", "Joghurt and 1 more expire by tomorrow."),
        ),
        (Expiring(count=1, first="Milk"), "en", ("Eat soon", "Milk expires by tomorrow.")),
        (
            Unsure(count=4),
            "en",
            ("Fridge check", "4 items nobody has seen in 3 weeks. Quick check?"),
        ),
        (
            Expiring(count=3, first="Joghurt"),
            "de",
            ("Bald essen", "Joghurt und noch 2 Sachen laufen bis morgen ab."),
        ),
        (Expiring(count=1, first="Milch"), "de", ("Bald essen", "Milch läuft bis morgen ab.")),
        (
            Unsure(count=4),
            "de",
            ("Kühlschrank-Check", "4 Sachen hat seit 3 Wochen niemand gesehen. Kurz nachschauen?"),
        ),
    ],
)
def test_renders_the_message_in_the_recipients_language(
    message: Digest, locale: Locale, text: tuple[str, str]
) -> None:
    assert render(message, locale) == text
