import pytest

from speis.foods.catalog import load_catalog
from speis.foods.flavors import guess_variant


@pytest.mark.parametrize(
    ("text", "key", "variant"),
    [
        ("ALMIGHURT ERD.", "yogurt", "Erdbeere"),
        ("Almighurt Erdbeere", "yogurt", "Erdbeere"),
        ("JOGHURT NATUR", "yogurt", "Natur"),
        ("Joghurt mild 3,8%", "yogurt", None),
        ("YOPRO BLAUBEERE", "protein_drink", "Blaubeere"),
        ("Ehrmann High Protein Pudding Chocolate", "protein_pudding", "Schoko"),
        ("WEIZENMEHL TYPE 405", "flour", "405"),
        ("ERDBEEREN 500G", "strawberries", None),
        ("ERDNUSS GESALZEN", "nuts", None),
    ],
)
def test_a_name_suggests_the_variety_it_names(text: str, key: str, variant: str | None) -> None:
    catalog = load_catalog()
    food = next(food for food in catalog.foods if food.key == key)

    names = [food.name.de, food.name.en]
    assert guess_variant(text, names, food.variants, catalog.flavors) == variant
