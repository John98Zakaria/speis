import asyncio
import random
from pathlib import Path

import pytest

from speis.foods.catalog import built_in_food_id
from speis.receipts import routes
from speis.receipts.rewe import NotAReweReceipt, ReceiptLine, parse_rewe, receipt_text
from speis.receipts.routes import MAX_BYTES
from tests.conftest import MakeUser
from tests.stock_helpers import CREAM, MILK, PUDDING, Home, command, receipt_pdf

CHICKEN = str(built_in_food_id("chicken_breast"))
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


def test_a_name_like_the_total_and_a_page_break_keep_the_items() -> None:
    text = """
        EUR
    SUMMER ROLLS                      2,49 B
    ----------------------------------------
    Seite 1 von 2
    MILCH                             1,19 B
    ----------------------------------------
    SUMME                   EUR       3,68
    """

    assert parse_rewe(text) == [ReceiptLine("SUMMER ROLLS", 1), ReceiptLine("MILCH", 1)]


def test_units_reach_their_item_across_other_lines() -> None:
    text = """
        EUR
    H-MILCH MINUS L                   3,78 B
    Seite 1 von 2
                 2 Stk x    1,89
    BANANE                            3,69 B
         0,850 kg x    1,45 EUR/kg
                 3 Stk x    1,23
    PFAND 0,25 EURO                   0,50 B *
    Seite 2 von 2
                 2 Stk x    0,25
    SUMME                   EUR       7,97
    """

    assert parse_rewe(text) == [ReceiptLine("H-MILCH MINUS L", 2), ReceiptLine("BANANE", 3)]


def test_units_stay_in_the_range_an_add_accepts() -> None:
    text = """
        EUR
    SAHNE                             0,00 B
                 0 Stk x    0,99
    WASSER                          150,00 B
              1500 Stk x    0,10
    SUMME                   EUR     150,00
    """

    assert parse_rewe(text) == [ReceiptLine("SAHNE", 1), ReceiptLine("WASSER", 999)]


def test_a_long_line_is_cut_to_what_a_link_accepts() -> None:
    assert receipt_text("x" * 100) == "X" * 80
    assert receipt_text("a" * 79 + " b") == "A" * 79


@pytest.mark.parametrize("text", ["", "Hello", "EUR\nMILCH  1,19 B\n", "MILCH 1,19 B\nSUMME 1,19"])
def test_text_that_is_not_a_rewe_receipt(text: str) -> None:
    with pytest.raises(NotAReweReceipt):
        parse_rewe(text)


def test_one_key_for_every_spelling_of_a_line() -> None:
    assert receipt_text("  h-Milch   minus l ") == "H-MILCH MINUS L"


@pytest.fixture
async def anna(make_user: MakeUser) -> Home:
    return await Home.of(await make_user("Anna"))


async def test_a_receipt_suggests_foods_for_its_lines(anna: Home) -> None:
    response = await anna.read_receipt(
        receipt_pdf(
            "HAEHNCHENBRUST      2,49 B",
            "H-MILCH MINUS L     3,78 B",
            "     2 Stk x    1,89",
            "PFAND 0,25 EURO     0,25 B *",
            "XQZJ VWKY           1,00 B",
        )
    )

    assert response.status_code == 200, response.text
    chicken, milk, nothing = response.json()
    assert chicken["text"] == "HAEHNCHENBRUST"
    assert chicken["match"]["type"] == "suggested"
    assert chicken["match"]["food_ids"][0] == CHICKEN
    assert len(chicken["match"]["food_ids"]) <= 3
    assert milk["units"] == 2
    assert nothing == {
        "text": "XQZJ VWKY",
        "units": 1,
        "match": {"type": "unknown", "product": None},
    }


async def test_a_receipt_tells_protein_products_and_cheeses_apart(anna: Home) -> None:
    response = await anna.read_receipt(
        receipt_pdf(
            "PROTEINPUDD. SCH    0,89 B",
            "YOPRO BLAUBEERE     1,89 B",
            "HUETTENKAESE        1,29 B",
            "GOUDA SCHEIBEN      2,49 B",
        )
    )

    assert [line["match"]["food_ids"][0] for line in response.json()] == [
        str(built_in_food_id(key))
        for key in ("protein_pudding", "protein_drink", "cottage_cheese", "gouda")
    ]


async def test_a_linked_line_is_known_and_a_new_link_replaces_it(
    anna: Home, make_user: MakeUser
) -> None:
    ben = await Home.of(await make_user("Ben"))
    pdf = receipt_pdf("H-MILCH MINUS L     3,78 B")

    await anna.send(command("link_receipt_text", text="h-milch  minus l", food_id=CREAM))
    first = (await anna.read_receipt(pdf)).json()
    await anna.send(command("link_receipt_text", text="H-MILCH MINUS L", food_id=MILK))
    second = (await anna.read_receipt(pdf)).json()

    assert first[0]["match"] == {"type": "known", "food_id": CREAM, "variant": None}
    assert second[0]["match"] == {"type": "known", "food_id": MILK, "variant": None}
    assert (await ben.read_receipt(pdf)).json()[0]["match"]["type"] == "suggested"


async def test_a_line_marked_as_not_food_is_not_food_until_linked_to_a_food(anna: Home) -> None:
    pdf = receipt_pdf("TRAGETASCHE     0,20 B")

    [result] = await anna.send(command("link_receipt_text", text="Tragetasche", food_id=None))
    first = (await anna.read_receipt(pdf)).json()
    await anna.send(command("link_receipt_text", text="TRAGETASCHE", food_id=MILK))
    second = (await anna.read_receipt(pdf)).json()

    assert result["status"] == "applied"
    assert first[0]["match"] == {"type": "not_food"}
    assert second[0]["match"] == {"type": "known", "food_id": MILK, "variant": None}


async def test_a_linked_line_remembers_its_variant(anna: Home) -> None:
    pdf = receipt_pdf("PROTEIN PUDD.SCHOKO     1,49 B", "PROTEIN PUDD.VANILLE     1,49 B")

    await anna.send(
        command("link_receipt_text", text="PROTEIN PUDD.SCHOKO", food_id=PUDDING, variant="Schoko"),
        command(
            "link_receipt_text", text="PROTEIN PUDD.VANILLE", food_id=PUDDING, variant="Vanille"
        ),
    )
    items = (await anna.read_receipt(pdf)).json()

    assert [item["match"] for item in items] == [
        {"type": "known", "food_id": PUDDING, "variant": "Schoko"},
        {"type": "known", "food_id": PUDDING, "variant": "Vanille"},
    ]


@pytest.mark.parametrize(
    ("content", "detail"),
    [
        (b"Hello", "not_a_pdf"),
        (b"%PDF-1.4 broken", "not_a_pdf"),
        (receipt_pdf().replace(b"(EUR)", b"(USD)"), "not_a_rewe_receipt"),
    ],
    ids=["text", "broken", "other-shop"],
)
async def test_an_upload_that_is_not_a_rewe_receipt(
    anna: Home, content: bytes, detail: str
) -> None:
    response = await anna.read_receipt(content)

    assert response.status_code == 422
    assert response.json()["detail"] == detail


async def test_linking_a_receipt_line_needs_text_and_a_food(anna: Home) -> None:
    blank = await anna.send(command("link_receipt_text", text="   ", food_id=MILK))
    missing = await anna.send(
        command("link_receipt_text", text="MILCH", food_id="00000000-0000-4000-8000-000000000000")
    )

    assert blank[0]["reason"] == "invalid_entry"
    assert missing[0]["reason"] == "food_not_found"


def damaged(seed: int) -> bytes:
    """A small receipt with a few bytes changed. These seeds make pypdf raise errors that are
    not its own: AttributeError, TypeError and ValueError."""
    rng = random.Random(seed)
    pdf = bytearray(receipt_pdf("MILCH  1,19 B"))
    for _ in range(rng.randint(1, 5)):
        at = rng.randrange(5, len(pdf))
        pdf[at] = rng.randrange(256)
    return bytes(pdf)


@pytest.mark.parametrize("seed", [346, 448, 16046])
async def test_a_damaged_pdf_is_not_a_pdf(anna: Home, seed: int) -> None:
    response = await anna.read_receipt(damaged(seed))

    assert response.status_code == 422
    assert response.json()["detail"] == "not_a_pdf"


@pytest.mark.parametrize(
    "error", [KeyError, IndexError, NotImplementedError, TypeError, AttributeError, ValueError]
)
async def test_any_error_while_reading_a_pdf_is_not_a_pdf(
    anna: Home, monkeypatch: pytest.MonkeyPatch, error: type[Exception]
) -> None:
    def broken(_: object) -> None:
        raise error

    monkeypatch.setattr(routes, "PdfReader", broken)

    response = await anna.read_receipt(receipt_pdf())

    assert response.status_code == 422
    assert response.json()["detail"] == "not_a_pdf"


async def test_a_receipt_is_read_off_the_event_loop(
    anna: Home, monkeypatch: pytest.MonkeyPatch
) -> None:
    read = routes.pdf_text
    loops: list[bool] = []

    def watched(content: bytes) -> str:
        try:
            asyncio.get_running_loop()
            loops.append(True)
        except RuntimeError:
            loops.append(False)
        return read(content)

    monkeypatch.setattr(routes, "pdf_text", watched)

    response = await anna.read_receipt(receipt_pdf("MILCH  1,19 B"))

    assert response.status_code == 200
    assert loops == [False]


async def test_an_upload_over_the_limit_is_refused_as_too_large(anna: Home) -> None:
    response = await anna.read_receipt(b"%PDF-" + b"0" * MAX_BYTES)

    assert response.status_code == 413


async def test_a_form_without_a_file_is_a_bad_request(anna: Home) -> None:
    body = b'--b\r\nContent-Disposition: form-data; name="data"\r\n\r\nhello\r\n--b--\r\n'
    response = await anna.client.post(
        f"/api/households/{anna.id}/receipts",
        content=body,
        headers={"content-type": "multipart/form-data; boundary=b"},
    )

    assert response.status_code == 400


async def test_a_long_line_can_be_linked_and_is_known_next_time(anna: Home) -> None:
    pdf = receipt_pdf("M" * 100 + "  1,19 B")

    [line] = (await anna.read_receipt(pdf)).json()
    [result] = await anna.send(command("link_receipt_text", text=line["text"], food_id=MILK))

    assert result["status"] == "applied"
    assert (await anna.read_receipt(pdf)).json()[0]["match"] == {
        "type": "known",
        "food_id": MILK,
        "variant": None,
    }


async def test_a_text_printed_twice_is_searched_once(
    anna: Home, monkeypatch: pytest.MonkeyPatch
) -> None:
    searched: list[str] = []
    search = routes.search_foods

    async def counted(session: object, household_id: object, text: str, limit: int) -> object:
        searched.append(text)
        return await search(session, household_id, text, limit)  # type: ignore[arg-type]

    monkeypatch.setattr(routes, "search_foods", counted)

    response = await anna.read_receipt(
        receipt_pdf("MILCH  1,19 B", "BROT  2,49 B", "MILCH  1,19 B")
    )

    assert [item["text"] for item in response.json()] == ["MILCH", "BROT", "MILCH"]
    assert response.json()[0]["match"] == response.json()[2]["match"]
    assert searched == ["MILCH", "BROT"]
