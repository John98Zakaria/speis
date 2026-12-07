"""EDEKA receipt rules, for the screenshots of a receipt in the EDEKA app and for the text of
its eBon PDF. Pure: no database, no network."""

import re
from collections.abc import Callable

from speis.receipts.lines import (
    AmountMissing,
    NotAReceipt,
    ParsedReceipt,
    ReceiptLine,
    after,
    bought,
    cents,
    merged,
    receipt_text,
)

_HEADER = re.compile(r"Einkauf vom\b.*")
_TOTAL = re.compile(r"Summe\s+(?P<amount>-?\d+,\d\d)\s*€")
_ITEM = re.compile(r"(?P<name>.*\S)\s+(?P<amount>-?\d+,\d\d)\s*€")

_PDF_HEADER = re.compile("EUR")
# The PDF counts its lines under the items, which other stores do not: `----------Posten: 9`.
_PDF_END = re.compile(r"-*\s*Posten:\s*\d+")
_PDF_TOTAL = re.compile(r"Summe\s+(?P<amount>-?\d+,\d\d)")
# The name, the amount, which a long name runs into (`BED/PREPAC24,16`), and a tax code such
# as `B`, `AW` or `*B`, or none.
_PDF_ITEM = re.compile(r"(?P<name>.*?\S)\s*(?P<amount>-?\d+,\d\d)\s*\*?[A-Z]{0,2}")
# Counter goods print as their category, `Beleg Wurst/Schinken BED / PREPACK`, not their name.
_CATEGORY = re.compile(r"(?P<category>BELEG .*?)\s*BED\s*/\s*PREPAC.*")


def parse_edeka(text: str) -> ParsedReceipt:
    """The items between `Einkauf vom …` and the first `Summe`; the app draws junk under it.
    Each item line ends in an amount and `€`, and a line without one, such as the store's
    address, is skipped."""
    lines = after(text, _HEADER)
    totals = ((i, total) for i, line in enumerate(lines) if (total := _TOTAL.fullmatch(line)))
    end, total = next(totals, (0, None))
    if total is None:
        raise NotAReceipt
    return items(
        [(item["name"], item["amount"]) for item in map(_ITEM.fullmatch, lines[:end]) if item],
        cents(total["amount"]),
    )


def parse_edeka_pdf(text: str) -> ParsedReceipt:
    """The items of an eBon PDF, between the `EUR` header and the `Posten:` count, with the
    `Summe` under it. The store's name is no sign: one branch is called "E Center Patschull"."""
    lines = after(text, _PDF_HEADER)
    end = next((i for i, line in enumerate(lines) if _PDF_END.fullmatch(line)), None)
    if end is None:
        raise NotAReceipt
    total = next(filter(None, map(_PDF_TOTAL.fullmatch, lines[end + 1 :])), None)
    if total is None:
        raise NotAReceipt
    return items(
        [(item["name"], item["amount"]) for item in map(_PDF_ITEM.fullmatch, lines[:end]) if item],
        cents(total["amount"]),
        _pdf_line,
    )


def _pdf_line(name: str) -> ReceiptLine:
    """A line named by its category is no product: it has no key, so the user picks the food
    each time and no link remembers it."""
    if category := _CATEGORY.fullmatch(name):
        return ReceiptLine(None, category["category"], 1)
    return ReceiptLine(name, name, 1)


def _line(name: str) -> ReceiptLine:
    return ReceiptLine(name, name, 1)


def items(
    printed: list[tuple[str, str]],
    total: int,
    line: Callable[[str], ReceiptLine] = _line,
) -> ParsedReceipt:
    """The bought items of the printed lines, each a name and an amount. A deposit, a discount
    or empties are no item. A negative line named like an earlier item cancels it: EDEKA sells
    weighed goods as a placeholder such as `FRISCHFLEISCH ERM.`, then takes it back and prints
    the real item. Every amount counts towards the total, so an amount missing from it is a
    line that was not read."""
    found: list[ReceiptLine] = []
    for name, amount in printed:
        name = receipt_text(name)
        if bought(name, amount):
            found.append(line(name))
        elif amount.startswith("-"):
            cancelled = next(
                (i for i in reversed(range(len(found))) if found[i].name == name), None
            )
            if cancelled is not None:
                del found[cancelled]
    short = total - sum(cents(amount) for _, amount in printed)
    return ParsedReceipt(merged(found), AmountMissing(short) if short > 0 else None)
