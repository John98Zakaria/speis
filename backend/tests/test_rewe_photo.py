from speis.receipts.lines import ReceiptLine
from speis.receipts.rewe import parse_rewe_photo


def test_a_rewe_photo_ignores_prices_that_ocr_garbled() -> None:
    text = """
    RENE Michael Weisbrod oHG
    EUR
    HA-BRUSTFILET  14,
    UNGAR. SALAMI  BBBBBB
    H-MILCH MINUS L
    2 Stk ×  0,
    PFAND 0,25 EURO  10100012
    2 Stk X
    SPAGHETTI NO.12  米
    2 Stk x2,69
    LEERG. MW V. ST  6,60 A *
    44 Stk X..
    7,99
    EUR  67,86
    SUMME  EUR  67,86
    """  # noqa: RUF001 - OCR reads the x of `2 Stk x` as a multiplication sign

    assert parse_rewe_photo(text).lines == [
        ReceiptLine("HA-BRUSTFILET", "HA-BRUSTFILET", 1),
        ReceiptLine("UNGAR. SALAMI", "UNGAR. SALAMI", 1),
        ReceiptLine("H-MILCH MINUS L", "H-MILCH MINUS L", 2),
        ReceiptLine("SPAGHETTI NO.12", "SPAGHETTI NO.12", 2),
    ]


def test_a_rewe_photo_reads_an_eur_header_that_ocr_joined_to_the_store_line_above() -> None:
    text = """
    REWE
    Rheinstr.47
    UID Nr.: DE812706034  EUR
    2,99 B
    FLAMMKUCHENB.
    SUMME
    """

    assert parse_rewe_photo(text).lines == [ReceiptLine("FLAMMKUCHENB.", "FLAMMKUCHENB.", 1)]


def test_a_rewe_photo_reads_an_eur_header_that_ocr_joined_to_the_first_item() -> None:
    text = """
    REWE
    UID Nr.: DE812706034
    FLAMMKUCHENB.  EUR
    2,99 B
    SUMME  EUR  2,99
    """

    assert parse_rewe_photo(text).lines == [ReceiptLine("FLAMMKUCHENB.", "FLAMMKUCHENB.", 1)]
