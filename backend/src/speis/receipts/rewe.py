"""REWE receipt rules, for the text of an eBon PDF and of a photo, and for Nahkauf, whose tills
print REWE's eBon. Pure: no database, no network."""

import re
from collections.abc import Callable
from itertools import takewhile
from typing import NamedTuple

from msgspec.structs import replace

from speis.receipts.lines import (
    AMOUNT,
    NotAReceipt,
    ParsedReceipt,
    ReceiptLine,
    body,
    bought,
    receipt_text,
    units,
)

_HEADER = re.compile("EUR")
_ITEM = re.compile(rf"(?P<text>.*\S)\s+(?P<amount>{AMOUNT})\s+[A-Z](?:\s+\*)?")
# The first column of a photo's line: the text up to the first gap between boxes.
_COLUMN = re.compile(r"\S+(?: \S+)*")


class _Rules(NamedTuple):
    """How a kind of REWE text names the store above the `EUR` header, prints a count line
    such as `2 Stk x 1,89`, ends its items, and prints an item: its name and amount, or None."""

    store: re.Pattern[str]
    quantity: re.Pattern[str]
    total: re.Pattern[str]
    item: Callable[[str], tuple[str, str] | None]


def _pdf_item(line: str) -> tuple[str, str] | None:
    item = _ITEM.fullmatch(line)
    return (item["text"], item["amount"]) if item else None


def _photo_item(line: str) -> tuple[str, str] | None:
    """No amount, so `bought` drops deposits and empties by name. A first column that is only
    `EUR` is the currency of the total, which OCR may put on a line of its own."""
    column = _COLUMN.match(line)
    if column is None or _HEADER.fullmatch(column[0]) or sum(map(str.isalpha, column[0])) < 2:
        return None
    return column[0], ""


# A PDF's text is exact: each item line ends in its amount and tax letter, so a divider or a
# page footer is no item.
_PDF = _Rules(
    store=re.compile(r"\bREWE\b"),
    quantity=re.compile(rf"(?P<units>\d+)\s+Stk\s+x\s+{AMOUNT}"),
    total=re.compile(rf"SUMME\s+EUR\s+{AMOUNT}"),
    item=_pdf_item,
)
# Nahkauf prints its name letter-spaced, `N A H K A U F`, above REWE's eBon.
_NAHKAUF = _PDF._replace(store=re.compile(r"\bN ?A ?H ?K ?A ?U ?F\b"))
# The paper curls, so OCR reads prices a line off or as junk, the `x` of `2 Stk x` as a
# multiplication sign, and `REWE` as `RENE` at times. An item is the first column of any line
# with two letters.
_PHOTO = _Rules(
    store=re.compile(r"\bRE[WN]E\b"),
    quantity=re.compile(r"(?P<units>\d+)\s*Stk\b.*"),
    total=re.compile(r"SUMME\b.*"),
    item=_photo_item,
)


def parse_rewe(text: str) -> ParsedReceipt:
    """The items of an eBon PDF."""
    return _parse(text, _PDF)


def parse_nahkauf(text: str) -> ParsedReceipt:
    """The items of a Nahkauf eBon PDF."""
    return _parse(text, _NAHKAUF)


def parse_rewe_photo(text: str) -> ParsedReceipt:
    """The items of a photo of a paper receipt. Its prices play no part."""
    return _parse(_header_apart(text), _PHOTO)


# OCR puts words of about one height on one line. The `EUR` over the prices stands between the
# `UID Nr.` line, the last of the store's head, and the first item, so on a flat photo it can
# join either.
_JOINED = re.compile(r"(?P<line>.*\S)\s+EUR")
_UID = re.compile(r"UID\b")


def _header_apart(text: str) -> str:
    """The text with an `EUR` header that OCR joined to the line above or below it on a line of
    its own: under the `UID Nr.` line, or else over the first item."""
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if _HEADER.fullmatch(line.strip()) or _PHOTO.total.fullmatch(line.strip()):
            break
        if joined := _JOINED.fullmatch(line.strip()):
            other = joined["line"]
            apart = [other, "EUR"] if _UID.match(other) else ["EUR", other]
            return "\n".join([*lines[:i], *apart, *lines[i + 1 :]])
    return text


def _parse(text: str, rules: _Rules) -> ParsedReceipt:
    """The bought items between the `EUR` header and the total, when a line above the header
    names the store: other stores print the same `EUR` and `SUMME`. A count line sets the units of
    the item line above it, across lines that are neither, such as a page break or a weight."""
    head = takewhile(lambda line: not _HEADER.fullmatch(line.strip()), text.splitlines())
    if not any(map(rules.store.search, head)):
        raise NotAReceipt
    items: list[ReceiptLine] = []
    last: int | None = None
    for line in body(text, _HEADER, rules.total):
        if count := rules.quantity.fullmatch(line):
            if last is not None:
                items[last] = replace(items[last], units=units(int(count["units"])))
            continue
        if (found := rules.item(line)) is None:
            continue
        name = receipt_text(found[0])
        if not bought(name, found[1]):
            last = None
            continue
        items.append(ReceiptLine(name, name, 1))
        last = len(items) - 1
    return ParsedReceipt(items)
