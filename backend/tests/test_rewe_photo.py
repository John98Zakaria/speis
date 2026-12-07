from pathlib import Path

import msgspec
import pytest

from speis.receipts.lines import ReceiptLine
from speis.receipts.photo import Word, rows, upside_down
from speis.receipts.rewe import parse_rewe_photo
from tests.conftest import MakeUser
from tests.stock_helpers import Home

PHOTOS = Path(__file__).parent / "receipts" / "photos"
# What OCR found on rewe-sideways.jpg turned upright.
WORDS = msgspec.json.decode((PHOTOS / "rewe-sideways-words.json").read_bytes(), type=list[Word])
ALDI_WORDS = msgspec.json.decode((PHOTOS / "aldi-sued-words.json").read_bytes(), type=list[Word])

# The items of the eBon PDF of the shop on rewe-sideways.jpg.
EBON = [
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


def unspaced(items: list[tuple[str, int]]) -> list[tuple[str, int]]:
    """OCR spaces a name its own way, `W. SUESS` for `W.SUESS`."""
    return [(name.replace(" ", ""), units) for name, units in items]


def upside_down_words(words: list[Word]) -> list[Word]:
    """The words as OCR finds them on the photo turned upside down: each box still reads, but
    bottom to top and right to left."""
    return [Word(word.text, x=-word.x, y=-word.y, height=word.height) for word in words]


def test_a_rewe_photo_reads_the_items_of_its_ebon() -> None:
    receipt = parse_rewe_photo(rows(WORDS))

    assert [(line.text, line.units) for line in receipt.lines] == [
        ("W. SUESS SCHOKO" if name == "W.SUESS SCHOKO" else name, units) for name, units in EBON
    ]
    assert receipt.unread == 0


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


@pytest.mark.parametrize("words", [WORDS, ALDI_WORDS], ids=["rewe", "aldi"])
def test_a_photo_upside_down_is_told_from_an_upright_one(words: list[Word]) -> None:
    assert not upside_down(rows(words))
    assert upside_down(rows(upside_down_words(words)))


@pytest.fixture
async def anna(make_user: MakeUser) -> Home:
    return await Home.of(await make_user("Anna"))


async def test_a_sideways_photo_of_a_rewe_receipt_lists_the_items_of_its_ebon(
    anna: Home,
) -> None:
    """Runs the real OCR twice: once on the photo as taken and once turned upright."""
    response = await anna.read_receipt_photo((PHOTOS / "rewe-sideways.jpg").read_bytes())

    assert response.status_code == 200, response.text
    receipt = response.json()
    items = [(item["name"], item["units"]) for item in receipt["items"]]
    assert unspaced(items) == unspaced(EBON)
    assert receipt["unread"] == 0
