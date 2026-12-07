"""REWE eBon rules. Pure: no database, no network."""

import re

from msgspec.structs import replace

from speis.receipts.lines import ParsedReceipt, ReceiptLine, body, bought, receipt_text, units

_ITEM = re.compile(r"(?P<text>.*\S)\s+(?P<amount>-?\d+,\d\d)\s+[A-Z](?:\s+\*)?")
_COUNT = re.compile(r"(?P<units>\d+)\s+Stk\s+x\s+-?\d+,\d\d")
_HEADER = re.compile("EUR")
_TOTAL = re.compile(r"SUMME\s+EUR\s+-?\d+,\d\d")


def parse_rewe(text: str) -> ParsedReceipt:
    """The bought items between the `EUR` header and the `SUMME EUR` total. A `2 Stk x 1,89`
    line sets the units of the item line above it, across lines that are neither, such as a
    page break or a weight."""
    items: list[ReceiptLine] = []
    last: int | None = None
    for line in body(text, _HEADER, _TOTAL):
        if count := _COUNT.fullmatch(line):
            if last is not None:
                items[last] = replace(items[last], units=units(count["units"]))
            continue
        item = _ITEM.fullmatch(line)
        if item is None:
            continue
        name = receipt_text(item["text"])
        if not bought(name, item["amount"]):
            last = None
            continue
        items.append(ReceiptLine(name, name, 1))
        last = len(items) - 1
    return ParsedReceipt(items)
