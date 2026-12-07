"""REWE receipt rules, for the text of an eBon PDF and of a photo. Pure: no database, no network."""

import re
from collections.abc import Callable

from msgspec.structs import replace

from speis.receipts.lines import ParsedReceipt, ReceiptLine, body, bought, receipt_text, units

_ITEM = re.compile(r"(?P<text>.*\S)\s+(?P<amount>-?\d+,\d\d)\s+[A-Z](?:\s+\*)?")
# The first column of a photo's line: the text up to the first gap between boxes.
_COLUMN = re.compile(r"\S+(?: \S+)*")
_COUNT = re.compile(r"(?P<units>\d+)\s*Stk\b.*")
_HEADER = re.compile("EUR")
_TOTAL = re.compile(r"SUMME\b.*")


def parse_rewe(text: str) -> ParsedReceipt:
    """The items of an eBon PDF. Each item line ends in its amount and tax letter, so a divider
    or a page footer is no item."""
    return _parse(text, _pdf_item)


def parse_rewe_photo(text: str) -> ParsedReceipt:
    """The items of a photo of a paper receipt. The paper curls, so OCR reads prices a line off
    or as junk: an item is the first column of any line with two letters, and its price plays
    no part."""
    return _parse(text, _photo_item)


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


def _parse(text: str, item: Callable[[str], tuple[str, str] | None]) -> ParsedReceipt:
    """The bought items between the `EUR` header and the `SUMME` total. A `2 Stk x 1,89` line
    sets the units of the item line above it, across lines that are neither, such as a page
    break or a weight."""
    items: list[ReceiptLine] = []
    last: int | None = None
    for line in body(text, _HEADER, _TOTAL):
        if count := _COUNT.fullmatch(line):
            if last is not None:
                items[last] = replace(items[last], units=units(count["units"]))
            continue
        if (found := item(line)) is None:
            continue
        name = receipt_text(found[0])
        if not bought(name, found[1]):
            last = None
            continue
        items.append(ReceiptLine(name, name, 1))
        last = len(items) - 1
    return ParsedReceipt(items)
