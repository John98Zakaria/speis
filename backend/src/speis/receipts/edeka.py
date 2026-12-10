"""EDEKA receipt rules, for the screenshots of a receipt in the EDEKA app and for the printed
receipt, as the text of its eBon PDF or a photo of the paper. Pure: no database, no network."""

import re
from collections.abc import Callable

from msgspec.structs import replace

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

_PRINT_HEADER = re.compile("EUR")
# The printed receipt counts its lines under the items, which other stores do not:
# `----------Posten: 9`.
_PRINT_END = re.compile(r"-*\s*Posten:\s*\d+")
# `Summe 37,62` in the PDF, `SUMME  €  87,89` on paper.
_PRINT_TOTAL = re.compile(rf"(?i:summe)\s+(?:€\s*)?(?P<amount>{AMOUNT})")
# The name, the amount, which a long name runs into (`BED/PREPAC24,16`), and a tax code such
# as `B`, `AW` or `*B`, or none.
_PRINT_ITEM = re.compile(rf"(?P<name>.*?\S)\s*(?P<amount>{AMOUNT})\s*\*?[A-Z]{{0,2}}")
# Counter goods print as their category, `Beleg Wurst/Schinken BED / PREPACK`, not their name.
_CATEGORY = re.compile(r"(?P<category>BELEG .*?)\s*BED\s*/\s*PREPAC.*")
# Several of one item print the price of one and the count before the amount:
# `MBK BROETCHEN 0,55 € x 4  2,20 A`. OCR may drop the count, and the amount over the price
# gives it.
_QUANTITY = re.compile(rf"(?P<name>.*?\S)\s+(?P<price>{AMOUNT})\s*€\s*[xX×]\s*(?P<count>\d*)")  # noqa: RUF001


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


def parse_edeka_photo(text: str) -> ParsedReceipt:
    """The items of screenshots of the app, or of a photo of the paper receipt."""
    try:
        return parse_edeka(text)
    except NotAReceipt:
        return parse_edeka_print(text)


def parse_edeka_print(text: str) -> ParsedReceipt:
    """The items of the printed receipt, as an eBon PDF or a photo of the paper: between the
    `EUR` header and the `Posten:` count, with the `Summe` under it. The store's name is no
    sign: one branch is called "E Center Patschull"."""
    lines = after(text, _PRINT_HEADER)
    end = next((i for i, line in enumerate(lines) if _PRINT_END.fullmatch(line)), None)
    if end is None:
        raise NotAReceipt
    total = next(filter(None, map(_PRINT_TOTAL.fullmatch, lines[end + 1 :])), None)
    if total is None:
        raise NotAReceipt
    return _items(lines[:end], _PRINT_ITEM, total["amount"], _print_line)


def _line(name: str) -> ReceiptLine:
    return ReceiptLine(name, name, 1)


def _print_line(name: str) -> ReceiptLine:
    """A line named by its category is no product: it has no key, so the user picks the food
    each time and no link remembers it."""
    if category := _CATEGORY.fullmatch(name):
        return ReceiptLine(None, category["category"], 1)
    return _line(name)


def _items(
    lines: list[str],
    item: re.Pattern[str],
    total: str,
    line: Callable[[str], ReceiptLine],
) -> ParsedReceipt:
    """The bought items of the lines that `item` reads as a name and an amount. A deposit, a
    discount or empties are no item. A negative line named like an earlier item cancels it:
    EDEKA sells weighed goods as a placeholder such as `FRISCHFLEISCH ERM.`, then takes it back
    and prints the real item. Every amount counts towards the total, so an amount missing from
    it is a line that was not read."""
    printed = [(found["name"], found["amount"]) for found in map(item.fullmatch, lines) if found]
    found: list[ReceiptLine] = []
    for name, amount in printed:
        name, count = _quantity(receipt_text(name), amount)
        if bought(name, amount):
            found.append(replace(line(name), units=count))
        elif amount.startswith("-"):
            cancelled = next(
                (i for i in reversed(range(len(found))) if found[i].name == name), None
            )
            if cancelled is not None:
                del found[cancelled]
    short = cents(total) - sum(cents(amount) for _, amount in printed)
    return ParsedReceipt(found, AmountMissing(short) if short > 0 else None)


def _quantity(name: str, amount: str) -> tuple[str, int]:
    """The name without a printed price and count, and the units it was bought."""
    quantity = _QUANTITY.fullmatch(name)
    if quantity is None:
        return name, 1
    price = cents(quantity["price"])
    count = int(quantity["count"]) if quantity["count"] else round(cents(amount) / max(price, 1))
    return quantity["name"], units(count)
