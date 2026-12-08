"""EDEKA receipt rules, for the screenshots of a receipt in the EDEKA app and for the printed
receipt, read from its eBon PDF or a photo of the paper. Pure: no database, no network."""

import re
from collections.abc import Callable

from speis.receipts.lines import (
    AMOUNT,
    AmountMissing,
    NotAReceipt,
    ParsedReceipt,
    ReceiptLine,
    after,
    bought,
    cents,
    receipt_text,
    units,
)

_HEADER = re.compile(r"Einkauf vom\b.*")
_TOTAL = re.compile(rf"Summe\s+(?P<amount>{AMOUNT})\s*€")
_ITEM = re.compile(rf"(?P<name>.*\S)\s+(?P<amount>{AMOUNT})\s*€")

_PDF_HEADER = re.compile("EUR")
# The PDF counts its lines under the items, which other stores do not: `----------Posten: 9`.
_PDF_END = re.compile(r"-*\s*Posten:\s*\d+")
# The PDF prints `Summe 37,62`, the paper `SUMME  €  87,89`.
_PDF_TOTAL = re.compile(rf"(?i:summe)\s+(?:€\s*)?(?P<amount>{AMOUNT})")
# The name, a count such as `7,99 € x 10`, the amount, which a long name runs into
# (`BED/PREPAC24,16`), and a tax code such as `B`, `AW` or `*B`, or none. OCR may lose the
# count's number, and the amount over the price gives it back.
_PDF_ITEM = re.compile(
    rf"(?P<name>.*?\S)(?:\s+(?P<price>{AMOUNT})\s*€?\s*[xX]\s*(?P<count>\d+)?)?"
    rf"\s*(?P<amount>{AMOUNT})\s*\*?[A-Z]{{0,2}}"
)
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
    return _items(lines[:end], _ITEM, total["amount"], _line)


def parse_edeka_print(text: str) -> ParsedReceipt:
    """The items of a printed receipt, from its eBon PDF or a photo of the paper, between the
    `EUR` header and the `Posten:` count, with the `Summe` under it. The store's name is no
    sign: one branch is called "E Center Patschull"."""
    lines = after(text, _PDF_HEADER)
    end = next((i for i, line in enumerate(lines) if _PDF_END.fullmatch(line)), None)
    if end is None:
        raise NotAReceipt
    total = next(filter(None, map(_PDF_TOTAL.fullmatch, lines[end + 1 :])), None)
    if total is None:
        raise NotAReceipt
    return _items(lines[:end], _PDF_ITEM, total["amount"], _print_line)


def _line(name: str, _: re.Match[str]) -> ReceiptLine:
    return ReceiptLine(name, name, 1)


def _print_line(name: str, found: re.Match[str]) -> ReceiptLine:
    """A line named by its category is no product: it has no key, so the user picks the food
    each time and no link remembers it."""
    if category := _CATEGORY.fullmatch(name):
        return ReceiptLine(None, category["category"], 1)
    return ReceiptLine(name, name, _count(found))


def _count(found: re.Match[str]) -> int:
    """The printed count, else the amount over the price, else 1."""
    if found["count"]:
        return units(int(found["count"]))
    if found["price"] and (price := cents(found["price"])) > 0:
        return units(round(cents(found["amount"]) / price))
    return 1


def _items(
    lines: list[str],
    item: re.Pattern[str],
    total: str,
    line: Callable[[str, re.Match[str]], ReceiptLine],
) -> ParsedReceipt:
    """The bought items of the lines that `item` reads as a name and an amount. A deposit, a
    discount or empties are no item. A negative line named like an earlier item cancels it:
    EDEKA sells weighed goods as a placeholder such as `FRISCHFLEISCH ERM.`, then takes it back
    and prints the real item. Every amount counts towards the total, so an amount missing from
    it is a line that was not read."""
    printed = [match for match in map(item.fullmatch, lines) if match]
    found: list[ReceiptLine] = []
    for match in printed:
        name, amount = receipt_text(match["name"]), match["amount"]
        if bought(name, amount):
            found.append(line(name, match))
        elif amount.startswith("-"):
            cancelled = next(
                (i for i in reversed(range(len(found))) if found[i].name == name), None
            )
            if cancelled is not None:
                del found[cancelled]
    short = cents(total) - sum(cents(match["amount"]) for match in printed)
    return ParsedReceipt(found, AmountMissing(short) if short > 0 else None)
