"""REWE eBon rules. Pure: no database, no network."""

import re

from msgspec import Struct

from speis.stock.apply import MAX_UNITS
from speis.stock.commands import RECEIPT_TEXT_LENGTH

_ITEM = re.compile(r"(?P<text>.*\S)\s+(?P<amount>-?\d+,\d\d)\s+[A-Z](?:\s+\*)?")
_COUNT = re.compile(r"(?P<units>\d+)\s+Stk\s+x\s+-?\d+,\d\d")
_TOTAL = re.compile(r"SUMME\s+EUR\s+-?\d+,\d\d")
_SKIPPED = ("PFAND", "LEERG", "COUPON", "RABATT")


class NotAReweReceipt(Exception):
    pass


class ReceiptLine(Struct, frozen=True):
    text: str
    units: int


def receipt_text(text: str) -> str:
    """The key of a receipt line, for aliases too: one space between words, upper case, and
    short enough for `link_receipt_text`."""
    return " ".join(text.split()).upper()[:RECEIPT_TEXT_LENGTH].rstrip()


def parse_rewe(text: str) -> list[ReceiptLine]:
    """The bought items between the `EUR` header and the `SUMME EUR` total, without deposits,
    empties, discounts and coupons. A `2 Stk x 1,89` line sets the units of the item line above
    it, across lines that are neither, such as a page break or a weight."""
    lines = [line.strip() for line in text.splitlines()]
    if "EUR" not in lines:
        raise NotAReweReceipt
    body = lines[lines.index("EUR") + 1 :]
    end = next((i for i, line in enumerate(body) if _TOTAL.fullmatch(line)), None)
    if end is None:
        raise NotAReweReceipt
    items: list[ReceiptLine] = []
    last: int | None = None
    for line in body[:end]:
        if count := _COUNT.fullmatch(line):
            if last is not None:
                units = min(max(int(count["units"]), 1), MAX_UNITS)
                items[last] = ReceiptLine(items[last].text, units)
            continue
        item = _ITEM.fullmatch(line)
        if item is None:
            continue
        name = receipt_text(item["text"])
        if item["amount"].startswith("-") or name.startswith(_SKIPPED):
            last = None
            continue
        items.append(ReceiptLine(name, 1))
        last = len(items) - 1
    return items
