import uuid
from typing import Any

import httpx
import pytest
import respx

from speis.barcodes import off
from speis.barcodes.off import PRODUCT_PATH, without_brand
from speis.barcodes.rules import OffFood, is_valid_barcode, match_categories
from speis.foods.catalog import built_in_food_id, load_catalog
from tests.conftest import PUBLIC_URL, MakeUser
from tests.stock_helpers import CREAM, MILK, PUDDING, SPICES, Home, command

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
        (["en:cheeses", "en:grated-cheese", "en:grated-mozzarella"], "mozzarella"),
        (["en:cheeses", "en:italian-cheeses", "en:mozzarella"], "mozzarella"),
        (["en:cheeses", "en:grated-cheese"], "grated_cheese"),
        (["en:canned-tomato-products", "en:tomato-pastes"], "tomato_paste"),
        (["en:sauces", "en:tomato-sauces", "en:tomato-purees"], "passata"),
        (
            ["en:canned-tomato-products", "en:canned-tomatoes", "en:peeled-tomatoes"],
            "canned_tomatoes",
        ),
        (["en:sauces", "en:tomato-sauces"], "pasta_sauce"),
        (["en:dog-and-cat-food", "en:cat-food"], "cat_wet_food"),
        (
            ["en:dog-and-cat-food", "en:cat-food", "en:wet-pet-food", "en:wet-cat-food"],
            "cat_wet_food",
        ),
        (
            ["en:dog-and-cat-food", "en:cat-food", "en:dry-pet-food", "en:dry-cat-food"],
            "cat_dry_food",
        ),
        (["en:dog-and-cat-food", "en:cat-food", "en:cat-biscuits"], "cat_treats"),
        (["en:dog-and-cat-food", "en:dog-food"], "dog_wet_food"),
        (
            ["en:dog-and-cat-food", "en:dog-food", "en:dry-pet-food", "en:dry-dog-food"],
            "dog_dry_food",
        ),
        (["en:dog-food", "en:dry-pet-food", "en:dry-dog-food", "en:dog-biscuit"], "dog_treats"),
    ],
)
def test_the_catalog_names_a_product_by_its_most_specific_category(
    tags: list[str], key: str
) -> None:
    foods = [
        OffFood(food.id, food.off_categories, food.off_name_words) for food in load_catalog().foods
    ]

    assert match_categories(tags, "", foods)[0] == built_in_food_id(key)


@pytest.mark.parametrize(
    ("name", "brands", "variety"),
    [
        ("Ostmann Zimt gemahlen", "Ostmann", "Zimt gemahlen"),
        ("Fuchs Ras el Hanout 40 g", "Fuchs", "Ras el Hanout"),
        ("OSTMANN Paprika edelsüß", "Ostmann,Ostmann Gewürze", "Paprika edelsüß"),
        ("Fuchs Gewürze Kurkuma gemahlen", "Fuchs, Fuchs Gewürze", "Kurkuma gemahlen"),
        ("Ja! Pfeffer schwarz gemahlen 50g", "Ja!", "Pfeffer schwarz gemahlen"),
        ("Gut & Günstig Haferflocken zart 500 g", "Gut & Günstig,Edeka", "Haferflocken zart"),
        ("Bio Kreuzkümmel - Alnatura", "Alnatura", "Bio Kreuzkümmel"),
        ("Weizenmehl Type 405, 1 kg", "Aurora", "Weizenmehl Type 405"),
        ("Jasmin Reis", "Ja!", "Jasmin Reis"),
        ("Zimt gemahlen", None, "Zimt gemahlen"),
        ("Nutella", "Nutella,Ferrero", "Nutella"),
    ],
)
def test_a_variety_from_a_product_name_leaves_out_its_brand_and_quantity(
    name: str, brands: str | None, variety: str
) -> None:
    assert without_brand(name, brands) == variety


async def test_a_scanned_spice_shows_its_name_without_the_brand(
    anna: Home, respx_mock: respx.Router
) -> None:
    route = open_food_facts(respx_mock).respond(
        json={
            "status": 1,
            "product": {
                "product_name": "Ostmann Zimt gemahlen",
                "brands": "Ostmann",
                "quantity": "40 g",
                "categories_tags": ["en:plant-based-foods", "en:condiments", "en:spices"],
            },
        }
    )

    response = await resolve(anna)

    assert response.json() == {
        "type": "suggested",
        "food_ids": [SPICES],
        "product": {"name": "Zimt gemahlen", "quantity": "40 g"},
    }
    assert "brands" in route.calls.last.request.url.params["fields"]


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


async def test_cat_food_is_found_in_open_pet_food_facts(
    anna: Home, respx_mock: respx.Router
) -> None:
    pet_food_facts = "https://world.openpetfoodfacts.org" + PRODUCT_PATH.format(code=CODE)
    route = open_food_facts(respx_mock).respond(302, headers={"location": pet_food_facts})
    respx_mock.get(pet_food_facts).respond(
        json={
            "status": 1,
            "product": {
                "product_name": "Kitekat Geflügel-Allerlei",
                "quantity": "12x85g",
                "categories_tags": [
                    "en:dog-and-cat-food",
                    "en:cat-food",
                    "en:wet-pet-food",
                    "en:wet-cat-food",
                ],
            },
        }
    )

    response = await resolve(anna)

    assert response.json()["food_ids"][0] == str(built_in_food_id("cat_wet_food"))
    assert route.calls.last.request.url.params["product_type"] == "all"


async def test_a_product_of_another_open_facts_database_is_unknown_without_a_second_request(
    anna: Home, respx_mock: respx.Router
) -> None:
    beauty_facts = "https://world.openbeautyfacts.org" + PRODUCT_PATH.format(code=CODE)
    open_food_facts(respx_mock).respond(302, headers={"location": beauty_facts})
    beauty = respx_mock.get(beauty_facts)

    response = await resolve(anna)

    assert response.json() == {"type": "unknown", "product": None}
    assert not beauty.called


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


def link_of(alias: dict[str, Any]) -> dict[str, Any]:
    """What a barcode link says, without who made it and when."""
    return {key: alias[key] for key in ("barcode", "food_id", "variant", "pack_size")}


async def test_a_linked_barcode_is_known_without_asking_open_food_facts(
    anna: Home, respx_mock: respx.Router
) -> None:
    route = open_food_facts(respx_mock)
    await anna.send(command("link_barcode", barcode=CODE, food_id=CREAM))
    await anna.send(command("link_barcode", barcode=CODE, food_id=MILK))

    response = await resolve(anna)
    aliases = await anna.client.get(f"/api/households/{anna.id}/barcodes")

    assert response.json() == {"type": "known", "food_id": MILK, "variant": None}
    assert [link_of(alias) for alias in aliases.json()] == [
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
    assert [link_of(alias) for alias in aliases.json()] == [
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
