"""EDEKA receipt rules, for the text of the screenshots of a receipt in the EDEKA app. Pure:
no database, no network."""

import re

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


def items(printed: list[tuple[str, str]], total: int) -> ParsedReceipt:
    """The bought items of the printed lines, each a name and an amount. A deposit, a discount
    or empties are no item. A negative line named like an earlier item cancels it: EDEKA sells
    weighed goods as a placeholder such as `FRISCHFLEISCH ERM.`, then takes it back and prints
    the real item. Every amount counts towards the total, so an amount missing from it is a
    line that was not read."""
    found: list[ReceiptLine] = []
    for name, amount in printed:
        name = receipt_text(name)
        if bought(name, amount):
            found.append(ReceiptLine(name, name, 1))
        elif amount.startswith("-"):
            cancelled = next(
                (i for i in reversed(range(len(found))) if found[i].text == name), None
            )
            if cancelled is not None:
                del found[cancelled]
    short = total - sum(cents(amount) for _, amount in printed)
    return ParsedReceipt(merged(found), AmountMissing(short) if short > 0 else None)
