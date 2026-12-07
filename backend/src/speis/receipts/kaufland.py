"""Kaufland receipt rules. Pure: no database, no network."""

import re

from speis.receipts.lines import ParsedReceipt, ReceiptLine, body, bought, receipt_text, units

_COUNT = r"(?P<units>\d+)\s+\*\s+\d+,\d\d"
_PRICE = r"(?P<amount>-?\d+,\d\d)\s+[A-Z]"
_ITEM = re.compile(rf"(?P<text>.*?\S)(?:\s+{_COUNT})?\s+{_PRICE}")
_COUNT_LINE = re.compile(rf"{_COUNT}\s+{_PRICE}")
_HEADER = re.compile(r"Preis\s+EUR")
_TOTAL = re.compile(r"Summe\s+-?\d+,\d\d")


def parse_kaufland(text: str) -> ParsedReceipt:
    """The bought items between the `Preis EUR` header and the `Summe` total. A count sits on
    the item line, `Gerolst.Medium 2 * 7,79 15,58 A`, or on the line under a name too long to
    share it, `Volvic Naturelle` then `2 * 8,10 16,20 A`."""
    items: list[ReceiptLine] = []
    above: str | None = None
    for line in body(text, _HEADER, _TOTAL):
        if (count := _COUNT_LINE.fullmatch(line)) and above is not None:
            name, amount, printed = above, count["amount"], count["units"]
        elif item := _ITEM.fullmatch(line):
            name, amount, printed = item["text"], item["amount"], item["units"] or "1"
        else:
            above = line
            continue
        above = None
        name = receipt_text(name)
        if bought(name, amount):
            items.append(ReceiptLine(name, name, units(printed)))
    return ParsedReceipt(items)
