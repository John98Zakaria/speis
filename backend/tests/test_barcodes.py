import uuid

import httpx
import pytest
import respx

from speis.barcodes import off
from speis.barcodes.off import PRODUCT_PATH
from speis.barcodes.rules import OffFood, is_valid_barcode, match_categories
from speis.foods.catalog import built_in_food_id, load_catalog
from tests.conftest import PUBLIC_URL, MakeUser
from tests.stock_helpers import CREAM, MILK, PUDDING, Home, command

CODE = "4006381333931"


@pytest.fixture
async def anna(make_user: MakeUser) -> Home:
    return await Home.of(await make_user("Anna"))


def open_food_facts(respx_mock: respx.Router, code: str = CODE) -> respx.Route:
    return respx_mock.get("https://world.openfoodfacts.org" + PRODUCT_PATH.format(code=code))


async def resolve(home: Home, code: str = CODE) -> httpx.Response:
    return await home.client.get(f"/api/households/{home.id}/barcodes/{code}/resolve")


@pytest.mark.parametrize(
    "code", ["4006381333931", "96385074", "036000291452", "01234565", "0012345000065"]
)
def test_valid_barcodes(code: str) -> None:
    assert is_valid_barcode(code)


@pytest.mark.parametrize(
    "code", ["4006381333932", "96385075", "123", "40063813339311", "\uff14006381333931", "abcdefgh"]
)
def test_invalid_barcodes(code: str) -> None:
    assert not is_valid_barcode(code)


def test_the_most_specific_category_wins() -> None:
    milk, cream, dairy = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    foods = [
        OffFood(dairy, ["en:dairies"], []),
        OffFood(milk, ["en:milks"], []),
        OffFood(cream, ["en:creams"], []),
    ]

    assert match_categories(["en:dairies", "en:milks", "en:whole-milks"], "", foods) == [
        milk,
        dairy,
    ]
    assert match_categories(["en:sodas"], "", foods) == []


def test_a_word_in_the_product_name_picks_the_variant_of_a_food() -> None:
    pudding, protein_pudding = uuid.uuid4(), uuid.uuid4()
    foods = [
        OffFood(pudding, ["en:puddings"], []),
        OffFood(protein_pudding, ["en:puddings"], ["protein"]),
    ]
    tags = ["en:desserts", "en:puddings"]

    assert match_categories(tags, "High-Protein-Pudding Schoko", foods) == [
        protein_pudding,
        pudding,
    ]
    assert match_categories(tags, "Schokopudding", foods) == [pudding]


@pytest.mark.parametrize(
    ("tags", "key"),
    [
        (["en:cereals-and-their-products", "en:breads", "en:bread-crumbs"], "breadcrumbs"),
        (["en:canned-foods", "en:meals", "en:canned-meals"], "canned_meal"),
        (["en:meals", "en:soups", "en:canned-meals", "en:canned-soups"], "canned_meal"),
        (["en:canned-foods", "en:canned-fishes"], "canned_food"),
    ],
)
def test_the_catalog_names_a_product_by_its_most_specific_category(
    tags: list[str], key: str
) -> None:
    assert match_categories(tags, "", _catalog_foods())[0] == built_in_food_id(key)


def test_a_food_never_matches_a_product_in_its_excluded_categories() -> None:
    chili, spices = uuid.uuid4(), uuid.uuid4()
    foods = [
        OffFood(chili, ["en:chili-peppers"], [], ["en:spices"]),
        OffFood(spices, ["en:spices"], []),
    ]

    assert match_categories(["en:spices", "en:chili-peppers"], "Piment", foods) == [spices]
    assert match_categories(["en:vegetables", "en:chili-peppers"], "Chili", foods) == [chili]


def test_fallback_words_name_a_product_only_when_no_category_matches() -> None:
    spices, salt = uuid.uuid4(), uuid.uuid4()
    foods = [
        OffFood(spices, ["en:spices"], [], [], ["gewürz", "koriander"]),
        OffFood(salt, ["en:salts"], []),
    ]

    assert match_categories([], "Koriander", foods) == [spices]
    assert match_categories(["en:salts"], "Gewürzsalz", foods) == [salt]
    assert match_categories([], "Apfelsaft", foods) == []


def _catalog_foods() -> list[OffFood]:
    return [
        OffFood(
            food.id,
            food.off_categories,
            food.off_name_words,
            food.off_not_categories,
            food.off_fallback_words,
        )
        for food in load_catalog().foods
    ]


@pytest.mark.parametrize(
    ("tags", "name"),
    [
        (["en:condiments", "en:herbs-and-spices", "en:spices", "en:nutmeg"], "Muskatnuss"),
        (["en:condiments", "en:spices", "en:chili-peppers", "en:groceries"], "Piment gemahlen"),
        (["en:Gewürze"], "Nelken ganz"),
        ([], "Koriander"),
        ([], "Chili Mix"),
        ([], "Garam Masala Gewürzmischung"),
    ],
)
def test_spice_jars_are_spices(tags: list[str], name: str) -> None:
    assert match_categories(tags, name, _catalog_foods())[0] == built_in_food_id("spices")


@pytest.mark.parametrize(
    "name", ["Pfefferminztee", "Currywurst", "Zimtschnecken", "Chili con Carne", "Pfefferbeißer"]
)
def test_products_that_only_sound_like_spices_are_not_spices(name: str) -> None:
    assert built_in_food_id("spices") not in match_categories([], name, _catalog_foods())


async def test_a_new_barcode_suggests_foods_and_shows_the_product(
    anna: Home, respx_mock: respx.Router
) -> None:
    route = open_food_facts(respx_mock).respond(
        json={
            "status": 1,
            "product": {
                "product_name": "Whipping cream",
                "product_name_de": "Schlagsahne 30 %",
                "quantity": "200 ml",
                "categories_tags": ["en:dairies", "en:creams", "en:whipping-creams"],
            },
        }
    )

    response = await resolve(anna)

    assert response.json() == {
        "type": "suggested",
        "food_ids": [CREAM],
        "product": {"name": "Schlagsahne 30 %", "quantity": "200 ml"},
    }
    request = route.calls.last.request
    assert request.headers["user-agent"] == f"Speis/0.1.0 ({PUBLIC_URL})"
    assert "categories_tags" in request.url.params["fields"]


async def test_a_new_barcode_suggests_the_variety_its_product_name_names(
    anna: Home, respx_mock: respx.Router
) -> None:
    open_food_facts(respx_mock).respond(
        json={
            "status": 1,
            "product": {
                "product_name_de": "Almighurt Erdbeere",
                "categories_tags": ["en:dairies", "en:yogurts", "en:fruit-yogurts"],
            },
        }
    )

    match = (await resolve(anna)).json()

    assert match["food_ids"][0] == str(built_in_food_id("yogurt"))
    assert match["guessed_variant"] == "Erdbeere"


async def test_a_product_without_a_matching_category_is_unknown_with_a_hint(
    anna: Home, respx_mock: respx.Router
) -> None:
    open_food_facts(respx_mock).respond(
        json={"status": 1, "product": {"product_name": "Space food", "categories_tags": []}}
    )

    response = await resolve(anna)

    assert response.json() == {
        "type": "unknown",
        "product": {"name": "Space food", "quantity": None},
    }


@pytest.mark.parametrize(
    "reply",
    [
        httpx.Response(404, json={"status": 0}),
        httpx.Response(200, json={"status": 0, "status_verbose": "product not found"}),
        httpx.Response(500),
        httpx.Response(200, text="<html>"),
        httpx.TimeoutException("slow"),
    ],
    ids=["404", "not-found", "500", "garbage", "timeout"],
)
async def test_open_food_facts_failures_are_unknown(
    anna: Home, respx_mock: respx.Router, reply: httpx.Response | Exception
) -> None:
    route = open_food_facts(respx_mock)
    if isinstance(reply, Exception):
        route.side_effect = reply
    else:
        route.respond(reply.status_code, content=reply.content)

    response = await resolve(anna)

    assert response.status_code == 200
    assert response.json() == {"type": "unknown", "product": None}


async def test_open_food_facts_is_asked_once_for_a_barcode_until_the_answer_is_old(
    anna: Home, make_user: MakeUser, respx_mock: respx.Router, monkeypatch: pytest.MonkeyPatch
) -> None:
    ben = await Home.of(await make_user("Ben"))
    missing = open_food_facts(respx_mock).respond(json={"status": 0})
    found = open_food_facts(respx_mock, "96385074").respond(
        json={"status": 1, "product": {"product_name": "Space food"}}
    )

    answers = [await resolve(anna), await resolve(ben), await resolve(anna, "96385074")]
    answers.append(await resolve(ben, "96385074"))
    monkeypatch.setattr(off, "CACHE_SECONDS", 0.0)
    await resolve(anna)

    assert [a.json()["product"] for a in answers] == [
        None,
        None,
        *[{"name": "Space food", "quantity": None}] * 2,
    ]
    assert (missing.call_count, found.call_count) == (2, 1)


async def test_open_food_facts_is_asked_again_after_a_failure(
    anna: Home, respx_mock: respx.Router
) -> None:
    route = open_food_facts(respx_mock)
    route.side_effect = [
        httpx.TimeoutException("slow"),
        httpx.Response(200, json={"status": 1, "product": {"product_name": "Space food"}}),
    ]

    answers = [(await resolve(anna)).json()["product"] for _ in range(2)]

    assert answers == [None, {"name": "Space food", "quantity": None}]


async def test_a_linked_barcode_is_known_without_asking_open_food_facts(
    anna: Home, respx_mock: respx.Router
) -> None:
    route = open_food_facts(respx_mock)
    await anna.send(command("link_barcode", barcode=CODE, food_id=CREAM))
    await anna.send(command("link_barcode", barcode=CODE, food_id=MILK))

    response = await resolve(anna)
    aliases = await anna.client.get(f"/api/households/{anna.id}/barcodes")

    assert response.json() == {"type": "known", "food_id": MILK, "variant": None}
    assert aliases.json() == [
        {"barcode": CODE, "food_id": MILK, "variant": None, "pack_size": None}
    ]
    assert not route.called


async def test_a_linked_barcode_remembers_its_variant(anna: Home) -> None:
    await anna.send(command("link_barcode", barcode=CODE, food_id=PUDDING, variant=" Schoko "))
    first = (await resolve(anna)).json()
    await anna.send(command("link_barcode", barcode=CODE, food_id=PUDDING))
    second = (await resolve(anna)).json()
    aliases = await anna.client.get(f"/api/households/{anna.id}/barcodes")

    assert first == {"type": "known", "food_id": PUDDING, "variant": "Schoko"}
    assert second == {"type": "known", "food_id": PUDDING, "variant": None}
    assert aliases.json() == [
        {"barcode": CODE, "food_id": PUDDING, "variant": None, "pack_size": None}
    ]


async def test_aliases_belong_to_one_household(
    anna: Home, make_user: MakeUser, respx_mock: respx.Router
) -> None:
    ben = await Home.of(await make_user("Ben"))
    open_food_facts(respx_mock).respond(json={"status": 0})
    await anna.send(command("link_barcode", barcode=CODE, food_id=MILK))

    assert (await resolve(ben)).json()["type"] == "unknown"
    assert (await ben.client.get(f"/api/households/{ben.id}/barcodes")).json() == []


async def test_an_invalid_barcode_is_refused_before_open_food_facts(
    anna: Home, respx_mock: respx.Router
) -> None:
    route = respx_mock.get(url__startswith="https://world.openfoodfacts.org/")

    response = await resolve(anna, "4006381333932")
    rejected = await anna.send(command("link_barcode", barcode="12345", food_id=MILK))

    assert response.status_code == 422
    assert not route.called
    assert rejected[0]["reason"] == "invalid_barcode"


async def test_linking_needs_a_food_of_this_household(anna: Home) -> None:
    rejected = await anna.send(command("link_barcode", barcode=CODE, food_id=str(uuid.uuid4())))

    assert rejected[0]["reason"] == "food_not_found"
