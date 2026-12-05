from collections.abc import Sequence
from datetime import date, timedelta
from statistics import median_low

REMEMBERED_SHELF_LIVES = 5


def predicted_shelf_life(recent: Sequence[int], catalog_days: int | None) -> int | None:
    """The household's median for this food and location, else the catalog default, else None."""
    if recent:
        return median_low(recent)
    return catalog_days


def predict_expiry(today: date, recent: Sequence[int], catalog_days: int | None) -> date | None:
    days = predicted_shelf_life(recent, catalog_days)
    return None if days is None else today + timedelta(days=days)


def remember_shelf_life(recent: Sequence[int], days: int) -> list[int]:
    return [*recent, days][-REMEMBERED_SHELF_LIVES:]
