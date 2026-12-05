from pathlib import Path

import pytest

from speis.receipts.rewe import NotAReweReceipt, ReceiptLine, parse_rewe, receipt_text

ITEMS = (Path(__file__).parent / "fixtures" / "rewe-items.txt").read_text()


def test_the_items_of_a_rewe_receipt() -> None:
    assert [(line.text, line.units) for line in parse_rewe(ITEMS)] == [
        ("HA-BRUSTFILET", 1),
        ("UNGAR. SALAMI", 1),
        ("HAEHNCHENSALAMI", 1),
        ("HAEHNCHENBRUST", 1),
        ("EIER FH WEISS", 1),
        ("H-MILCH MINUS L", 2),
        ("ALMIGHURT ERD.", 1),
        ("YOPRO BLAUBEERE", 1),
        ("YOPRO STRACI", 1),
        ("PROTEINPUDD. SCH", 1),
        ("PROTEINPUDD. VAN", 1),
        ("BIO TK KAISERG.", 1),
        ("LINGUINE NO.7", 1),
        ("SPAGHETTI NO.12", 2),
        ("FUSILLI NR.34", 1),
        ("W.SUESS SCHOKO", 1),
        ("GEROLST. MEDIUM", 2),
        ("NATURELLE", 2),
    ]


def test_weight_discounts_and_coupons() -> None:
    text = """
        EUR
    BANANE                            1,23 B
         0,850 kg x    1,45 EUR/kg
    PFAND 0,25 EURO                   0,25 B *
                 2 Stk x    0,25
    RABATT 10%                       -0,12 B
    COUPON KAFFEE                    -1,00 B
    Bio  Vollmilch                    1,19 B
    ----------------------------------------
    SUMME                   EUR       2,30
    """

    assert parse_rewe(text) == [ReceiptLine("BANANE", 1), ReceiptLine("BIO VOLLMILCH", 1)]


@pytest.mark.parametrize("text", ["", "Hello", "EUR\nMILCH  1,19 B\n", "MILCH 1,19 B\nSUMME 1,19"])
def test_text_that_is_not_a_rewe_receipt(text: str) -> None:
    with pytest.raises(NotAReweReceipt):
        parse_rewe(text)


def test_one_key_for_every_spelling_of_a_line() -> None:
    assert receipt_text("  h-Milch   minus l ") == "H-MILCH MINUS L"
