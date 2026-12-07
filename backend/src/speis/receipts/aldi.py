"""Aldi receipt rules, for the text OCR reads off a photo. Pure: no database, no network."""

import re
from collections import Counter

from speis.receipts.lines import ParsedReceipt, ReceiptLine, body, bought, receipt_text, units

# The number, the name up to the first gap between columns, and the price when OCR read it.
_ITEM = re.compile(r"(?P<number>\d{6})\s+(?P<name>\S+(?: \S+)*)(?P<rest>.*)")
_AMOUNT = re.compile(r"-?\d+,\d\d")
_HEADER = re.compile(r"ALDI\b.*")
# Aldi prints the total letter-spaced, "S u m m e".
_TOTAL = re.compile(r"S ?u ?m ?m ?e\b.*")
_COUNT = re.compile(r"(?P<count>\d+)\s+Artikel\b.*")


def parse_aldi(text: str) -> ParsedReceipt:
    """The items between the `ALDI` header and the `Summe` total, keyed by article number, with
    one unit for every line that prints the number. A line whose price OCR could not read is
    still an item. `unread` is how many of the `35 Artikel` under the total no line was read for."""
    names: dict[str, str] = {}
    printed: Counter[str] = Counter()
    read = 0
    for line in body(text, _HEADER, _TOTAL):
        if (item := _ITEM.fullmatch(line)) is None:
            continue
        read += 1
        name = receipt_text(item["name"])
        amount = _AMOUNT.search(item["rest"])
        if bought(name, amount[0] if amount else ""):
            names.setdefault(item["number"], name)
            printed[item["number"]] += 1
    count = next((int(m["count"]) for m in map(_COUNT.fullmatch, text.splitlines()) if m), read)
    return ParsedReceipt(
        [
            ReceiptLine(f"ALDI {number}", name, units(str(printed[number])))
            for number, name in names.items()
        ],
        unread=max(count - read, 0),
    )
