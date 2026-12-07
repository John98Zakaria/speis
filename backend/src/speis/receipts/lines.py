"""What every store's receipt parser shares. Pure: no database, no network."""

import re

from msgspec import Struct

from speis.stock.apply import MAX_UNITS
from speis.stock.commands import RECEIPT_TEXT_LENGTH

_SKIPPED = ("PFAND", "LEERG", "COUPON", "RABATT")


class NotAReceipt(Exception):
    """The text is not a receipt of the store whose parser read it."""


class ReceiptLine(Struct, frozen=True):
    """`text` is the alias key that `link_receipt_text` stores. `name` is the printed name, to
    show and to search foods with. They differ where the store prints an article number."""

    text: str
    name: str
    units: int


class ParsedReceipt(Struct, frozen=True):
    """`unread` is how many items the store says it printed that no line was read for, 0 when
    it prints no count."""

    lines: list[ReceiptLine]
    unread: int = 0


def receipt_text(text: str) -> str:
    """The key of a receipt line, for aliases too: one space between words, upper case, and
    short enough for `link_receipt_text`."""
    return " ".join(text.split()).upper()[:RECEIPT_TEXT_LENGTH].rstrip()


def bought(name: str, amount: str) -> bool:
    """False for deposits, empties, coupons, discounts, and every negative amount."""
    return not amount.startswith("-") and not name.startswith(_SKIPPED)


def units(printed: str) -> int:
    """The printed count, within the 1 to 999 that `add` accepts."""
    return min(max(int(printed), 1), MAX_UNITS)


def after(text: str, header: re.Pattern[str]) -> list[str]:
    """The stripped lines after the first header line. Without one it is not this store's
    receipt."""
    lines = [line.strip() for line in text.splitlines()]
    start = next((i for i, line in enumerate(lines) if header.fullmatch(line)), None)
    if start is None:
        raise NotAReceipt
    return lines[start + 1 :]


def body(text: str, header: re.Pattern[str], total: re.Pattern[str]) -> list[str]:
    """The stripped lines after the first header line and before the first total line after
    it. Without either it is not this store's receipt."""
    rest = after(text, header)
    end = next((i for i, line in enumerate(rest) if total.fullmatch(line)), None)
    if end is None:
        raise NotAReceipt
    return rest[:end]
