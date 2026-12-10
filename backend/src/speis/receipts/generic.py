"""Receipt rules for a store without rules of its own. Pure: no database, no network."""

import re
from itertools import accumulate
from typing import NamedTuple

from msgspec.structs import replace

from speis.receipts.lines import (
    NotAReceipt,
    ParsedReceipt,
    ReceiptLine,
    bought,
    receipt_text,
    units,
)

_TIMES = r"[xX*×]"  # noqa: RUF001


class _Rules(NamedTuple):
    """How a receipt prints its lines, for one decimal mark: `1,29` in German, `1.29` in
    English."""

    item: re.Pattern[str]
    count_line: re.Pattern[str]
    total: re.Pattern[str]


def _rules(point: str) -> _Rules:
    """The rules for amounts with this decimal mark. An amount is never the end of a number
    with thousands, `2.800,00` or `2,800.00`: a receipt prints none."""
    amount = rf"(?<![\d.,])-?\d+{point}\d\d(?!\d)"
    # A count as stores print it: `2 x 1,29`, `2 * 1,29`, `2 Stk x 1,29` or `1,29 € x 2`,
    # where OCR may lose the count.
    count = (
        rf"(?P<count>\d+)\s*(?:Stk|St)?\.?\s*{_TIMES}\s*(?P<price>{amount})(?:\s*€)?"
        rf"|(?P<price2>{amount})\s*€?\s*{_TIMES}\s*(?P<count2>\d*)"
    )
    # A weight, `0,952 kg` or `1,614 kg x 1,29 EUR/kg`, which is one unit.
    weight = rf"\d+{point}\d{{3}}\s*kg(?:\s*{_TIMES}\s*{amount}\s*(?:€|EUR)?/kg)?"
    # The amount closes the line, with the currency and a tax code such as `A`, `B *`, `*B`
    # or dm's `1` after it. A long name may run into it: `BED/PREPAC24,16 W`.
    item = (
        rf"(?P<name>.*?)(?:(?:^|\s+)(?:{count}|{weight}))?\s*(?P<amount>{amount})"
        rf"(?:\s*(?:€|EUR))?(?:\s*\*?[A-Z]{{1,2}}|\s+\d)?(?:\s*\*)?"
    )
    # The total, `SUMME EUR 67,86` or `zu zahlen 1,19`. A `Zwischensumme` amid the items is
    # no total and no item.
    total = (
        rf"(?i:(?P<sub>zwischen)?summe|endsumme|gesamt\w*|total|zu\s+zahlen)\b\D*?"
        rf"(?P<amount>{amount})(?:\s*(?:€|EUR))?"
    )
    return _Rules(re.compile(item), re.compile(count), re.compile(total))


# The German mark first: on a German receipt `0.33` is a size, as in `SPEZI 0.33L`.
_RULE_SETS = (_rules(","), _rules(r"\."))
_CURRENCY = re.compile(r"\bEUR\b|€")
# An invoice or an order adds its tax above the total, where a till prints it under, or gives
# each row a column of its rate: `Mutti Passata 7% 1  3.19  3.19`.
_TAX = re.compile(r"(?i:mwst|ust|vat|steuer)\b.*|.*\d\s?%\s+\d.*")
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
    for rules in _RULE_SETS:
        lines = [_read(line, rules) for line in texts]
        for end, total in enumerate(map(rules.total.fullmatch, texts)):
            if total is None or total["sub"]:
                continue
            start = _start(lines[:end], _cents(total["amount"]))
            if start is None or any(line.tax for line in lines[start:end]):
                continue
            if items := _items(lines[max(start - 1, 0) : end]):
                return ParsedReceipt(items)
    raise NotAReceipt


def _read(line: str, rules: _Rules) -> _Line:
    if rules.total.fullmatch(line):
        return _Line()
    if found := rules.count_line.fullmatch(line):
        count, price = _count(found)
        return _Line(times=count, price=price) if count else _Line()
    if found := rules.item.fullmatch(line):
        name = _name(found["name"])
        amount = _cents(found["amount"])
        count, price = _count(found)
        if count is None and price and amount > 0 and amount % price == 0:
            count = amount // price
        return _Line(name, amount, count, tax=bool(name and _TAX.match(name)))
    return _Line(name=_name(line))


def _cents(amount: str) -> int:
    """`-1,29` or `-1.29` as -129."""
    return int(amount.replace(",", "").replace(".", ""))


def _name(text: str) -> str | None:
    """The text as a name, or None for a divider or a stray mark."""
    return text if sum(map(str.isalpha, text)) >= 2 else None


def _count(found: re.Match[str]) -> tuple[int | None, int | None]:
    """The printed count, and the price of one."""
    count, price = found["count"] or found["count2"], found["price"] or found["price2"]
    return (int(count) if count else None), (_cents(price) if price else None)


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
