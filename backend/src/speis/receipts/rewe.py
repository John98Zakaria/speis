"""REWE eBon rules. Pure: no database, no network."""

import re

from msgspec import Struct

_ITEM = re.compile(r"(?P<text>.*\S)\s+(?P<amount>-?\d+,\d\d)\s+[A-Z](?:\s+\*)?")
_COUNT = re.compile(r"(?P<units>\d+)\s+Stk\s+x\s+-?\d+,\d\d")
_SKIPPED = ("PFAND", "LEERG", "COUPON", "RABATT")
_TRANSLITERATED = (("AE", "A"), ("OE", "O"), ("UE", "U"))


class NotAReweReceipt(Exception):
    pass


class ReceiptLine(Struct, frozen=True):
    text: str
    units: int


def receipt_text(text: str) -> str:
    """The key of a receipt line, for aliases too: one space between words, upper case."""
    return " ".join(text.split()).upper()


def search_query(text: str) -> str:
    """REWE prints Ä, Ö and Ü as AE, OE and UE. The catalog terms drop the accent instead."""
    for printed, plain in _TRANSLITERATED:
        text = text.replace(printed, plain)
    return text


def parse_rewe(text: str) -> list[ReceiptLine]:
    """The bought items between the `EUR` header and the total, without deposits, empties,
    discounts and coupons. A `2 Stk x 1,89` line under an item sets its units."""
    lines = [line.strip() for line in text.splitlines()]
    if "EUR" not in lines:
        raise NotAReweReceipt
    body = lines[lines.index("EUR") + 1 :]
    end = next(
        (i for i, line in enumerate(body) if line.startswith("----") or line.startswith("SUMME")),
        None,
    )
    if end is None:
        raise NotAReweReceipt
    items: list[ReceiptLine] = []
    last: int | None = None
    for line in body[:end]:
        if (count := _COUNT.fullmatch(line)) and last is not None:
            items[last] = ReceiptLine(items[last].text, int(count["units"]))
            continue
        last = None
        item = _ITEM.fullmatch(line)
        if item is None:
            continue
        name = receipt_text(item["text"])
        if item["amount"].startswith("-") or name.startswith(_SKIPPED):
            continue
        items.append(ReceiptLine(name, 1))
        last = len(items) - 1
    return items
