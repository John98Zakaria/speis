"""Receipt rules for a store without rules of its own. Pure: no database, no network."""

import re
from itertools import accumulate
from typing import NamedTuple

from msgspec.structs import replace

from speis.receipts.lines import (
    AMOUNT,
    NotAReceipt,
    ParsedReceipt,
    ReceiptLine,
    bought,
    cents,
    receipt_text,
    units,
)

# An amount, but not the end of `2.800,00`: a receipt prints no thousands.
_AMOUNT = rf"(?<![\d.]){AMOUNT}"
# A count as stores print it: `2 x 1,29`, `2 * 1,29`, `2 Stk x 1,29` or `1,29 € x 2`, where
# OCR may lose the count.
_TIMES = r"[xX*×]"  # noqa: RUF001
_COUNT = (
    rf"(?P<count>\d+)\s*(?:Stk|St)?\.?\s*{_TIMES}\s*(?P<price>{AMOUNT})(?:\s*€)?"
    rf"|(?P<price2>{AMOUNT})\s*€?\s*{_TIMES}\s*(?P<count2>\d*)"
)
# A weight, `0,952 kg` or `1,614 kg x 1,29 EUR/kg`, which is one unit.
_WEIGHT = rf"\d+,\d{{3}}\s*kg(?:\s*{_TIMES}\s*{AMOUNT}\s*(?:€|EUR)?/kg)?"
# The amount closes the line, with the currency and a tax code such as `A`, `B *`, `*B` or
# dm's `1` after it. A long name may run into it: `BED/PREPAC24,16 W`.
_ITEM = re.compile(
    rf"(?P<name>.*?)(?:(?:^|\s+)(?:{_COUNT}|{_WEIGHT}))?\s*(?P<amount>{_AMOUNT})"
    rf"(?:\s*(?:€|EUR))?(?:\s*\*?[A-Z]{{1,2}}|\s+\d)?(?:\s*\*)?"
)
_COUNT_LINE = re.compile(_COUNT)
# The total, `SUMME EUR 67,86` or `zu zahlen 1,19`. A `Zwischensumme` amid the items is no
# total and no item.
_TOTAL = re.compile(
    rf"(?i:(?P<sub>zwischen)?summe|endsumme|gesamt\w*|total|zu\s+zahlen)\b\D*?"
    rf"(?P<amount>{_AMOUNT})(?:\s*(?:€|EUR))?"
)
_CURRENCY = re.compile(r"\bEUR\b|€")
# An invoice or an order adds its tax above the total, where a till prints it under.
_TAX = re.compile(r"(?i:mwst|ust|vat|steuer)\b.*")
_INVOICE = re.compile(r"(?i:invoice|rechnungs-?(?:nummer|nr)|rechnung\s*(?:#|nr)|bestellnummer)\b")


class _Line(NamedTuple):
    """A line as these rules read it. An item has an amount in cents, and a name unless it is
    on the line above. A count line has a count and the price of one but no amount. Any other
    line has neither, and its text may be the name of the item under it."""

    name: str | None = None
    cents: int | None = None
    times: int | None = None
    price: int | None = None
    tax: bool = False


def parse_generic(text: str) -> ParsedReceipt:
    """The bought items of a receipt from any store: the lines that end in an amount, above
    the first total whose amount they add up to exactly. Other text with amounts fails that
    sum, and so does an invoice that adds tax above its total. One priced line would meet it by
    chance, so it takes two, and a receipt of nothing bought is none either."""
    if not _CURRENCY.search(text) or _INVOICE.search(text):
        raise NotAReceipt
    texts = [line.strip() for line in text.splitlines()]
    lines = list(map(_read, texts))
    for end, total in enumerate(map(_TOTAL.fullmatch, texts)):
        if total is None or total["sub"]:
            continue
        start = _start(lines[:end], cents(total["amount"]))
        if start is None or any(line.tax for line in lines[start:end]):
            continue
        if items := _items(lines[max(start - 1, 0) : end]):
            return ParsedReceipt(items)
    raise NotAReceipt


def _read(line: str) -> _Line:
    if _TOTAL.fullmatch(line):
        return _Line()
    if found := _COUNT_LINE.fullmatch(line):
        count, price = _count(found)
        return _Line(times=count, price=price) if count else _Line()
    if found := _ITEM.fullmatch(line):
        name = _name(found["name"])
        amount = cents(found["amount"])
        count, price = _count(found)
        if count is None and price and amount > 0 and amount % price == 0:
            count = amount // price
        return _Line(name, amount, count, tax=bool(name and _TAX.match(name)))
    return _Line(name=_name(line))


def _name(text: str) -> str | None:
    """The text as a name, or None for a divider or a stray mark."""
    return text if sum(map(str.isalpha, text)) >= 2 else None


def _count(found: re.Match[str]) -> tuple[int | None, int | None]:
    """The printed count, and the price of one."""
    count, price = found["count"] or found["count2"], found["price"] or found["price2"]
    return (int(count) if count else None), (cents(price) if price else None)


def _start(lines: list[_Line], total: int) -> int | None:
    """The first of the lines from which the amounts to the end add up to the total, when that
    takes two of them or more."""
    priced = [i for i, line in enumerate(lines) if line.cents is not None]
    sums = accumulate(lines[i].cents or 0 for i in reversed(priced))
    taken = max((n for n, cut in enumerate(sums, 1) if cut == total and n >= 2), default=None)
    return None if taken is None else priced[-taken]


def _items(lines: list[_Line]) -> list[ReceiptLine]:
    """The bought items of the lines. A line without a name takes the text above it. A count
    line belongs to the item whose amount it gives, above it or under it. A negative line
    named like an earlier item takes it back, as a till does with a wrong scan."""
    items: list[ReceiptLine] = []
    above: str | None = None
    counted: _Line | None = None
    last: tuple[int, int] | None = None
    for line in lines:
        if line.cents is None and line.times is not None and line.price is not None:
            if last is not None and last[1] == line.times * line.price:
                items[last[0]] = replace(items[last[0]], units=units(line.times))
                counted = None
            else:
                counted = line
            last = None
            continue
        if line.cents is None:
            above = line.name
            continue
        name = receipt_text(line.name or above or "")
        count = line.times
        if count is None and counted is not None and counted.times is not None:
            count = counted.times if counted.times * (counted.price or 0) == line.cents else None
        above = counted = last = None
        if line.cents < 0:
            taken = next((i for i in reversed(range(len(items))) if items[i].name == name), None)
            if taken is not None:
                del items[taken]
        elif name and bought(name, ""):
            items.append(ReceiptLine(name, name, units(count or 1)))
            last = (len(items) - 1, line.cents)
    return items
