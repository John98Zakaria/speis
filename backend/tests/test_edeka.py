from pathlib import Path

import pytest

from speis.receipts import routes
from speis.receipts.edeka import parse_edeka, parse_edeka_pdf
from speis.receipts.lines import AmountMissing, NotAReceipt, ParsedReceipt, ReceiptLine
from speis.receipts.photo import Word, page_lines, stitch
from speis.receipts.stores import PARSERS, PHOTO_PARSERS, parse_receipt
from tests.conftest import MakeUser
from tests.stock_helpers import MILK, Home, command, text_pdf

PHOTOS = Path(__file__).parent / "receipts" / "photos"
# The eBon PDF of the shop on screenshots b, cut at the total.
PDF_ITEMS = (Path(__file__).parent / "fixtures" / "edeka-items.txt").read_text()


def printed(spec: str) -> list[tuple[str, int]]:
    """`DE CEC.CAPELLINI *2, AEPFEL` as rows with their units."""
    rows = []
    for item in spec.split(", "):
        name, _, units = item.partition(" *")
        rows.append((name, int(units or 1)))
    return rows


# The items of three receipts in the EDEKA app, typed off the screenshots.
A = printed(
    "HOHES C MULTI 1L, HERZ.TRAUB.KL.MIX, HERZ.MANGOS, HERZ.EIER FLH, AEPFEL, EGEN MANDARINEN, "
    "MINI ROMANASALAT, HERZ.BRIOCHE BUN, KOEL.MUES.JOG.HIM., AURORA WEIZENMEHL, "
    "G&G BBM DI.VO.BROT, DE CEC.CAPELLINI *2, DE CEC.GALLETTI, GAEA GR.OLIVEN, "
    "HERZ.SALAMI SAU. *2, HERZ.SER.SCHINK., HERZ.LFR H-MILCH *3, HERZ.CHORIZO EX., "
    "SEITEN.PROT.PULVER, MINUSL SAHNE Z.K. *4, GUTFR.HAEHN.BRUST *2, HENGLEIN GNOCCHI, "
    "FALA OMA'S HEFE, B.L.FRUCHT&KNUSPER, G&G MUELLBEUTEL, PERWOLL RENEW, RAID MUECKENABWEHR, "
    "OHROP.WACHSSTOEPS., PREP.BUTTER CHICK., PREP.PROT.PASTA, IGLO RAHM-SPINAT, BUND-ZWIEBELN, "
    "KERRYG.BURG.CHEDD., LANDL.MISCHSTREI., HACK RIND ZU GAREN, LEBERW KALBFL GOLD, "
    "FLEISCHWURST RING"
)
B = printed(
    "CHAR RUMPSTEAK, HOFGLUEC BRATW Z G, G&G BRILLENPUTZT., HEINZ TOMA.KETCHUP, SALAME MILANO, "
    "PAUL.SPEZI Z.0,33L, BIO AEPFEL, SALAKIS LEICHT"
)
# The scroll hid a fourth G&G THUNFISCHFILET: no screenshot shows its name, only a cut 1,29 €.
C = printed(
    "RAPPS SCHORLE 1L, SELTERS MED.12X1L *2, HERZ.MANDARINEN, MINI ROMANASALAT, G&G GURKEN, "
    "G&G CHAMPIGNONS, G&G PAPRIKA MIX, HERZ.TRAUBEN, PFLAUMEN ROT, SL ERDBEEREN, "
    "OETK.VIT.KNUSPER *2, DEPOT STUMPENKERZE, BARILLA SPAGHETTO., G&G THUNFISCHFILET *3, "
    "G&G MOZZARELLA, HERZ.SALAMI TRA., HERZ.PROSCIUTTO, HOFGL.F.STREIFEN, G&G L.F.H-MILCH 1L, "
    "YOUC.MANGO CHICKEN, YOUCOOK PASTA, AQUASALE MEERSALZ, HERZ.BURGER BUNS, CASTELLO CHEDDAR, "
    "MINUSL SAHNE Z.K. *2, EHRM.H.PROT.PUDD. *3, B.L.FRUCHT&KNUSPER *2, HERZ.MORTADELLA *2, "
    "GUTF.ROAST CHICKEN, GUTFR.ROAST TURKEY, LEGO 11508, FRISCHKAESE, HACK RIND ZU GAREN"
)


def word(text: str, y: float) -> Word:
    return Word(text, x=100, y=y, height=40)


def test_lines_cut_where_screenshots_meet_are_dropped() -> None:
    """The name stays clear of the top edge, but its price touches it, so the whole line goes."""
    words = [
        word("GUTER HAEHN BRUST", y=26),
        Word("2,99€", x=900, y=20, height=40),
        word("AEPFEL  2,99€", y=500),
        word("MINI ROMANASALAT", y=985),
    ]

    assert page_lines(words, 1000, cut_top=True, cut_bottom=True) == ["AEPFEL  2,99€"]
    assert page_lines(words, 1000, cut_top=False, cut_bottom=False) == [
        "GUTER HAEHN BRUST  2,99€",
        "AEPFEL  2,99€",
        "MINI ROMANASALAT",
    ]


def test_screenshots_stitch_at_the_lines_they_share() -> None:
    first = ["Einkauf vom 08.10.2026", "AEPFEL  2,99€", "HERZ.MANGOS  2,99€"]
    second = ["HERZ.MANGOS  2,99€", "MINI ROMANASALAT  0,66€"]

    assert stitch([first, second, ["Summe  6,64 €"]]) == [
        "Einkauf vom 08.10.2026",
        "AEPFEL  2,99€",
        "HERZ.MANGOS  2,99€",
        "MINI ROMANASALAT  0,66€",
        "Summe  6,64 €",
    ]


def test_an_item_bought_twice_across_a_seam_keeps_both_lines() -> None:
    first = ["AEPFEL  2,99€", "MINUSL SAHNE Z.K.  1,59€"]
    second = ["MINUSL SAHNE Z.K.  1,59€", "MINUSL SAHNE Z.K.  1,59€", "BUND-ZWIEBELN  0,99€"]

    assert stitch([first, second]) == [
        "AEPFEL  2,99€",
        "MINUSL SAHNE Z.K.  1,59€",
        "MINUSL SAHNE Z.K.  1,59€",
        "BUND-ZWIEBELN  0,99€",
    ]


def test_a_negative_line_cancels_the_weighed_goods_it_names() -> None:
    text = """
    Einkauf vom 08.10.2026, 19:05 Uhr
    EDEKA
    Eschollbrücker Straße 44, 64295 Darmstadt
    HOHES C MULTI 1L  2,89€
    Pfand  0,25€
    DE CEC.CAPELLINI  1,29€
    App Preis / Rabatt  -0,18€
    FRISCHFLEISCH ERM.  8,43€
    DE CEC.CAPELLINI  1,29€
    FRISCHFLEISCH ERM.  -8,43€
    HACK RIND ZU GAREN  8,43€
    LEERGUT EINW.ALLG.  -0,25€
    Summe  13,72 €
    SALAKIS LEICHT  3,99€
    """

    receipt = parse_receipt(text, PHOTO_PARSERS)

    assert receipt.lines == [
        ReceiptLine("HOHES C MULTI 1L", "HOHES C MULTI 1L", 1),
        ReceiptLine("DE CEC.CAPELLINI", "DE CEC.CAPELLINI", 2),
        ReceiptLine("HACK RIND ZU GAREN", "HACK RIND ZU GAREN", 1),
    ]
    assert receipt.missing is None


def test_a_total_above_the_amounts_read_names_what_is_missing() -> None:
    text = "Einkauf vom 10.02.2026\nG&G THUNFISCHFILET  1,29€\nLEGO 11508  12,99€\nSumme  15,57 €"

    assert parse_edeka(text).missing == AmountMissing(129)


def test_an_edeka_pdf_lists_its_items_and_counter_goods_by_category() -> None:
    """The PDF loses the names of counter goods: the screenshots of the same shop show the
    first category is CHAR RUMPSTEAK and HOFGLUEC BRATW Z G, the second SALAME MILANO."""
    assert parse_edeka_pdf(PDF_ITEMS) == ParsedReceipt(
        [
            ReceiptLine(None, "BELEG FRISCHFLEISCH + GEFLÜGEL", 1),
            ReceiptLine("G&G BRILLENPUTZT.", "G&G BRILLENPUTZT.", 1),
            ReceiptLine("HEINZ TOMA.KETCHUP", "HEINZ TOMA.KETCHUP", 1),
            ReceiptLine(None, "BELEG WURST/SCHINKEN", 1),
            ReceiptLine("PAUL.SPEZI Z.0,33L", "PAUL.SPEZI Z.0,33L", 1),
            ReceiptLine("BIO AEPFEL", "BIO AEPFEL", 1),
            ReceiptLine("SALAKIS LEICHT", "SALAKIS LEICHT", 1),
        ]
    )


def test_screenshots_and_the_pdf_of_one_shop_agree_on_every_product() -> None:
    products = [(line.text, line.units) for line in parse_edeka_pdf(PDF_ITEMS).lines if line.text]

    assert products == [
        row for row in B if row[0] not in {"CHAR RUMPSTEAK", "HOFGLUEC BRATW Z G", "SALAME MILANO"}
    ]


def test_an_edeka_pdf_line_with_a_glued_amount_or_any_tax_code_is_an_item() -> None:
    text = """
    EDEKA Center
    EUR
    VOLLMILCH 3,8% LANGE HALTBAR1,19
    HEINZ TOMA.KETCHUP 1,99 AW
    PFAND 0,25*B
    BIO AEPFEL 3,99 A
    KAESE ERM. 3,34 B
    KAESE ERM. -3,34 B
    BIO AEPFEL 3,99 A
    ----------Posten: 7
    Summe 11,41
    """

    receipt = parse_receipt(text, PARSERS)

    assert receipt.lines == [
        ReceiptLine("VOLLMILCH 3,8% LANGE HALTBAR", "VOLLMILCH 3,8% LANGE HALTBAR", 1),
        ReceiptLine("HEINZ TOMA.KETCHUP", "HEINZ TOMA.KETCHUP", 1),
        ReceiptLine("BIO AEPFEL", "BIO AEPFEL", 2),
    ]
    assert receipt.missing is None


@pytest.mark.parametrize(
    "text", ["", "EUR\nBIO AEPFEL 3,99 A\nSumme 3,99", "EUR\nBIO AEPFEL 3,99 A\n----Posten: 1"]
)
def test_text_without_a_count_and_a_total_is_not_an_edeka_pdf(text: str) -> None:
    with pytest.raises(NotAReceipt):
        parse_edeka_pdf(text)


@pytest.fixture
async def anna(make_user: MakeUser) -> Home:
    return await Home.of(await make_user("Anna"))


@pytest.mark.parametrize(
    ("receipt", "screenshots", "rows", "missing"),
    [
        ("a", 5, A, None),
        ("b", 3, B, None),
        ("c", 5, C, {"type": "amount_missing", "cents": 129}),
    ],
)
async def test_the_screenshots_of_an_edeka_receipt_list_its_items(
    anna: Home, receipt: str, screenshots: int, rows: list[tuple[str, int]], missing: object
) -> None:
    """Runs the real OCR on every screenshot, about 1.5 s each."""
    images = [(PHOTOS / f"edeka-{receipt}-{n}.jpg").read_bytes() for n in range(1, screenshots + 1)]

    response = await anna.read_receipt_photo(*images)

    assert response.status_code == 200, response.text
    answer = response.json()
    assert [(item["text"], item["units"]) for item in answer["items"]] == rows
    assert answer["missing"] == missing


async def test_more_images_than_a_receipt_has_screenshots(anna: Home) -> None:
    image = (PHOTOS / "edeka-b-3.jpg").read_bytes()

    response = await anna.read_receipt_photo(*[image] * (routes.MAX_IMAGES + 1))

    assert response.status_code == 413
    assert response.json()["detail"] == "receipt_too_large"


async def test_a_category_line_never_takes_a_food_linked_before(anna: Home) -> None:
    """Even a link stored for its printed text, as an older Speis made, is not used."""
    await anna.send(command("link_receipt_text", text="BELEG WURST/SCHINKEN", food_id=MILK))
    pdf = text_pdf(
        "EDEKA Center",
        "EUR",
        "Beleg Wurst/Schinken BED / PREPACK1,44",
        "BIO AEPFEL 3,99 A",
        "----------Posten: 2",
        "Summe 5,43",
    )

    receipt = (await anna.read_receipt(pdf)).json()

    assert receipt["items"][0] == {
        "text": None,
        "name": "BELEG WURST/SCHINKEN",
        "units": 1,
        "match": {"type": "unknown", "product": None},
    }
    assert receipt["missing"] is None
