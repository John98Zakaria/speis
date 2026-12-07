"""Every store whose receipts Speis reads. Pure: no database, no network."""

from collections.abc import Callable

from msgspec import Struct

from speis.receipts.kaufland import parse_kaufland
from speis.receipts.lines import NotAReceipt, ReceiptLine
from speis.receipts.rewe import parse_rewe

PARSERS: dict[str, Callable[[str], list[ReceiptLine]]] = {
    "kaufland": parse_kaufland,
    "rewe": parse_rewe,
}


class ParsedReceipt(Struct, frozen=True):
    store: str
    lines: list[ReceiptLine]


def parse_receipt(text: str) -> ParsedReceipt:
    """The items of the first store whose header and total the text has."""
    for store, parse in PARSERS.items():
        try:
            return ParsedReceipt(store, parse(text))
        except NotAReceipt:
            continue
    raise NotAReceipt
