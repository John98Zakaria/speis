import time
from difflib import SequenceMatcher
from io import BytesIO
from pathlib import Path

import msgspec
import pytest
from PIL import Image

from speis.receipts import routes
from speis.receipts.aldi import parse_aldi
from speis.receipts.lines import NotAReceipt, ParsedReceipt, ReceiptLine
from speis.receipts.photo import Word, rows
from speis.receipts.stores import PHOTO_PARSERS, parse_receipt
from tests.conftest import MakeUser
from tests.stock_helpers import Home

PHOTOS = Path(__file__).parent / "receipts" / "photos"
# What OCR found on aldi-sued.jpg.
WORDS = msgspec.json.decode((PHOTOS / "aldi-sued-words.json").read_bytes(), type=list[Word])

# The items printed on aldi-sued.jpg, typed off the photo: 35 lines, two of them printed twice.
PRINTED = [
    ("317329", "Meersalzschinken", 1),
    ("203713", "Ital. Salami 100g", 1),
    ("202910", "Herzhafte Edelsal", 1),
    ("414874", "Iglo Schlemmerf.", 1),
    ("191940", "Garnelen ASC Natur", 2),
    ("695361", "Grana P. ger. 150g", 1),
    ("654182", "Fol Epi XXL", 1),
    ("597349", "Bio Hähn. Brustfil", 1),
    ("665935", "Schmand LF 24%", 1),
    ("637132", "Ital. Mortad. 150g", 1),
    ("536383", "Islän. Räucherl.", 1),
    ("524817", "Topa 41g. 10x200", 1),
    ("616398", "Bio Kompostbeutel", 1),
    ("734782", "Lenor WSP Basis 71", 1),
    ("414982", "Iglo Stäbchen", 1),
    ("788416", "Kräuter-Mix 3", 1),
    ("469749", "F&G Rind Entrecote", 1),
    ("334712", "Rustikales Baguett", 1),
    ("635479", "Bio Lachs 200g", 1),
    ("603226", "Äpfel Bio 600g", 1),
    ("662394", "Speisezwiebeln rot", 1),
    ("755929", "*Shiatsu-Mass.-Ger", 1),
    ("187409", "Laugenstange", 1),
    ("696549", "Mini-Pack Tomaten", 1),
    ("203530", "Patros", 1),
    ("204066", "Bio-Schi/Baconw.", 2),
    ("477931", "Flammkuchenteig", 1),
    ("737761", "Küchenhelfer", 1),
    ("205207", "Herta Finesse 100g", 1),
    ("752447", "Flex.Stabfeuerzeug", 1),
    ("616728", "Mülls.Zugb.60/120L", 1),
    ("202682", "Dt. Markenbut 250g", 1),
    ("491807", "Spitzpaprika Mix", 1),
]


def test_the_items_of_an_aldi_photo_by_article_number() -> None:
    receipt = parse_receipt(rows(WORDS), PHOTO_PARSERS)

    assert [(line.text, line.units) for line in receipt.lines] == [
        (f"ALDI {number}", units) for number, _, units in PRINTED
    ]
    assert receipt.unread == 0


def test_the_names_of_an_aldi_photo_are_close_to_what_is_printed() -> None:
    """OCR misreads a letter here and there, `Epi` as `Ep1`. The name is only shown and
    searched, so close is enough, and the price never joins it."""
    receipt = parse_receipt(rows(WORDS), PHOTO_PARSERS)

    for line, (_, name, _) in zip(receipt.lines, PRINTED, strict=True):
        assert SequenceMatcher(None, line.name, name.upper()).ratio() > 0.85, line
    assert [line.name for line in receipt.lines if "FLAMMKUCHEN" in line.name] == [
        "FLAMMKUCHENTEIG"
    ]


def test_an_item_that_ocr_missed_is_counted_as_unread() -> None:
    without = [word for word in WORDS if not word.text.startswith("187409")]

    receipt = parse_receipt(rows(without), PHOTO_PARSERS)

    assert receipt.unread == 1
    assert "ALDI 187409" not in [line.text for line in receipt.lines]


def test_rows_put_a_price_a_few_pixels_off_on_its_name_and_not_on_the_next_line() -> None:
    words = [
        Word("2,49 A", x=900, y=100, height=28),
        Word("317329 Meersalzschinken", x=560, y=104, height=30),
        Word("1,99 A", x=900, y=123, height=28),
        Word("203713 Ital. Salami 100g", x=560, y=126, height=30),
    ]

    assert rows(words) == "317329 Meersalzschinken  2,49 A\n203713 Ital. Salami 100g  1,99 A"


@pytest.mark.parametrize(
    "end",
    ["S u m m e  4,97", "Summe  4,97", "K-U-N-D-E-N-B-E-L-E-G", "K--N-D-E-N", "Bezahlung VISA", ""],
)
def test_aldi_items_end_at_the_total_the_banner_the_payment_or_the_photo(end: str) -> None:
    text = f"""
    ALDI SÜD
    665935 Schmand LF 24%  0,99 A
    {end}
    477931 Flammkuchenteig  1,99 A
    """
    expected = [ReceiptLine("ALDI 665935", "SCHMAND LF 24%", 1)]
    if not end:
        expected.append(ReceiptLine("ALDI 477931", "FLAMMKUCHENTEIG", 1))

    assert parse_aldi(text).lines == expected


def test_an_aldi_line_whose_name_ocr_lost_is_named_by_its_number() -> None:
    text = "ALDI SÜD\n662480\n598226 Brieffach und Müll  2,79 B\nSumme  2,79\n2 Artikel"

    assert parse_aldi(text) == ParsedReceipt(
        [
            ReceiptLine("ALDI 662480", "662480", 1),
            ReceiptLine("ALDI 598226", "BRIEFFACH UND MÜLL", 1),
        ]
    )


def test_an_aldi_line_without_a_readable_price_is_an_item() -> None:
    text = """
    ALDI SÜD
    665935 Schmand LF 24%  0A
    477931 Flammkuchenteig
    123456 Leergut  -0,25 A
    S u m m e  1,98
    3 Artikel
    """

    assert parse_aldi(text).lines == [
        ReceiptLine("ALDI 665935", "SCHMAND LF 24%", 1),
        ReceiptLine("ALDI 477931", "FLAMMKUCHENTEIG", 1),
    ]
    assert parse_aldi(text).unread == 0


def test_an_aldi_receipt_without_a_count_has_nothing_unread() -> None:
    assert parse_aldi("ALDI\n665935 Schmand  0,99 A\nSumme 0,99").unread == 0


@pytest.mark.parametrize("text", ["", "665935 Schmand  0,99 A\nSumme 0,99"])
def test_text_that_is_not_an_aldi_receipt(text: str) -> None:
    with pytest.raises(NotAReceipt):
        parse_aldi(text)


def png(width: int, height: int) -> bytes:
    """A blank black and white PNG: small as a file however many pixels it has."""
    out = BytesIO()
    Image.new("1", (width, height), 1).save(out, "PNG")
    return out.getvalue()


@pytest.fixture
async def anna(make_user: MakeUser) -> Home:
    return await Home.of(await make_user("Anna"))


async def test_a_photo_of_an_aldi_receipt_lists_its_items(anna: Home) -> None:
    """Runs the real OCR: about 3 s on one core, plus loading the models in a new worker."""
    response = await anna.read_receipt_photo((PHOTOS / "aldi-sued.jpg").read_bytes())

    assert response.status_code == 200, response.text
    receipt = response.json()
    assert [(item["text"], item["units"]) for item in receipt["items"]] == [
        (f"ALDI {number}", units) for number, _, units in PRINTED
    ]
    assert receipt["unread"] == 0
    assert receipt["items"][0]["name"] == "MEERSALZSCHINKEN"


async def test_a_photo_of_an_aldi_receipt_upside_down_lists_its_items(anna: Home) -> None:
    """Runs the real OCR twice: upside down, and again turned upright, which reads better."""
    out = BytesIO()
    Image.open(PHOTOS / "aldi-sued.jpg").rotate(180).save(out, "JPEG", quality=92)

    response = await anna.read_receipt_photo(out.getvalue())

    assert response.status_code == 200, response.text
    assert [(item["text"], item["units"]) for item in response.json()["items"]] == [
        (f"ALDI {number}", units) for number, _, units in PRINTED
    ]


@pytest.mark.parametrize(
    ("content", "detail"),
    [(b"%PDF-1.4 not a photo", "not_an_image"), (png(200, 100), "unsupported_receipt")],
    ids=["pdf", "blank"],
)
async def test_an_upload_that_is_not_a_receipt_photo(
    anna: Home, content: bytes, detail: str
) -> None:
    response = await anna.read_receipt_photo(content)

    assert response.status_code == 422
    assert response.json()["detail"] == detail


@pytest.mark.parametrize(
    "content",
    [b"0" * (routes.MAX_PHOTO_BYTES + 1), png(8000, 7000), png(15000, 15000)],
    ids=["bytes", "pixels", "decompression-bomb"],
)
async def test_a_photo_too_large_for_a_receipt(anna: Home, content: bytes) -> None:
    response = await anna.read_receipt_photo(content)

    assert response.status_code == 413
    if len(content) <= routes.MAX_PHOTO_BYTES:
        assert response.json()["detail"] == "receipt_too_large"


async def test_a_photo_that_takes_too_long_to_read_is_too_large(
    anna: Home, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(routes, "OCR_SECONDS", 0.2)

    started = time.monotonic()
    response = await anna.read_receipt_photo((PHOTOS / "aldi-sued.jpg").read_bytes())

    assert response.status_code == 413
    assert response.json()["detail"] == "receipt_too_large"
    assert time.monotonic() - started < 2
