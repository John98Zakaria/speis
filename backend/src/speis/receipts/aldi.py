"""Aldi receipt rules, for the text OCR reads off a photo. Pure: no database, no network."""

import re
from collections import Counter
from itertools import takewhile

from speis.receipts.lines import (
    ItemsMissing,
    ParsedReceipt,
    ReceiptLine,
    after,
    bought,
    receipt_text,
    units,
)

# The number, then the name up to the first gap between columns and the price when OCR read
# them.
_ITEM = re.compile(r"(?P<number>\d{6})(?:\s+(?P<name>\S+(?: \S+)*)(?P<rest>.*))?")
_AMOUNT = re.compile(r"-?\d+,\d\d")
_HEADER = re.compile(r"ALDI\b.*")
# The total, printed letter-spaced as "S u m m e", or what follows the items when the photo
# stops above it: the "K-U-N-D-E-N-B-E-L-E-G" banner, which OCR reads as "K--" at times, and
# the payment.
_END = re.compile(r"S\s*u\s*m\s*m\s*e\b.*|K-U-N.*|K--.*|Bezahlung\b.*")
_COUNT = re.compile(r"(?P<count>\d+)\s+Artikel\b.*")


def parse_aldi(text: str) -> ParsedReceipt:
    """The items after the `ALDI` header, up to the `Summe` total, the banner or the payment
    under them, or the end of the photo. They are keyed by article number, with one unit for
    every line that prints the number. A line whose price or name OCR could not read is still
    an item, named by its number when the name is lost. `missing` counts the `35 Artikel`
    under the total that no line was read for, and is None when the photo shows no count."""
    names: dict[str, str] = {}
    printed: Counter[str] = Counter()
    read = 0
    for line in takewhile(lambda line: not _END.fullmatch(line), after(text, _HEADER)):
        if (item := _ITEM.fullmatch(line)) is None:
            continue
        read += 1
        name = receipt_text(item["name"] or item["number"])
        amount = _AMOUNT.search(item["rest"] or "")
        if bought(name, amount[0] if amount else ""):
            names.setdefault(item["number"], name)
            printed[item["number"]] += 1
    count = next((int(m["count"]) for m in map(_COUNT.fullmatch, text.splitlines()) if m), read)
    return ParsedReceipt(
        [
            ReceiptLine(f"ALDI {number}", name, units(str(printed[number])))
            for number, name in names.items()
        ],
        missing=ItemsMissing(count - read) if count > read else None,
    )
