"""Every store whose receipts Speis reads. Pure: no database, no network."""

from collections.abc import Callable

from speis.receipts.aldi import parse_aldi
from speis.receipts.edeka import parse_edeka, parse_edeka_pdf
from speis.receipts.kaufland import parse_kaufland
from speis.receipts.lines import NotAReceipt, ParsedReceipt
from speis.receipts.rewe import parse_rewe, parse_rewe_photo

type Parser = Callable[[str], ParsedReceipt]

# A PDF's text is exact. A photo's prices are not, so a photo reads with rules that ignore them.
PARSERS: tuple[Parser, ...] = (parse_kaufland, parse_rewe, parse_edeka_pdf)
PHOTO_PARSERS: tuple[Parser, ...] = (parse_aldi, parse_rewe_photo, parse_edeka)


def parse_receipt(text: str, parsers: tuple[Parser, ...]) -> ParsedReceipt:
    """The items of the first store whose header and total the text has."""
    for parse in parsers:
        try:
            return parse(text)
        except NotAReceipt:
            continue
    raise NotAReceipt
