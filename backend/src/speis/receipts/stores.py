"""Every store whose receipts Speis reads. Pure: no database, no network."""

from collections.abc import Callable

from msgspec.structs import replace

from speis.receipts.aldi import parse_aldi
from speis.receipts.edeka import parse_edeka, parse_edeka_print
from speis.receipts.kaufland import parse_kaufland
from speis.receipts.lines import NotAReceipt, ParsedReceipt, merged
from speis.receipts.rewe import parse_rewe, parse_rewe_photo

type Parser = Callable[[str], ParsedReceipt]

# A PDF's text is exact. A photo's prices are not, so a photo reads with rules that ignore them.
PARSERS: tuple[Parser, ...] = (parse_kaufland, parse_rewe, parse_edeka_print)
PHOTO_PARSERS: tuple[Parser, ...] = (parse_aldi, parse_rewe_photo, parse_edeka, parse_edeka_print)


def parse_receipt(text: str, parsers: tuple[Parser, ...]) -> ParsedReceipt:
    """The items of the first store that the text is a receipt of. Lines with the same text are
    one row, whatever the store: Aldi prints a line per item, and Kaufland or EDEKA print the
    same product again further down."""
    for parse in parsers:
        try:
            parsed = parse(text)
        except NotAReceipt:
            continue
        return replace(parsed, lines=merged(parsed.lines))
    raise NotAReceipt
