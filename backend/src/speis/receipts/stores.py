"""Every store whose receipts Speis reads. Pure: no database, no network."""

from collections.abc import Callable

from speis.receipts.kaufland import parse_kaufland
from speis.receipts.lines import NotAReceipt, ReceiptLine
from speis.receipts.rewe import parse_rewe

PARSERS: tuple[Callable[[str], list[ReceiptLine]], ...] = (parse_kaufland, parse_rewe)


def parse_receipt(text: str) -> list[ReceiptLine]:
    """The items of the first store whose header and total the text has."""
    for parse in PARSERS:
        try:
            return parse(text)
        except NotAReceipt:
            continue
    raise NotAReceipt
