from functools import cache
from pathlib import Path
from typing import get_args
from uuid import UUID, uuid5

import msgspec

from speis.domain import Category, DateKind, StockKind

SPEIS_NAMESPACE = UUID("6f1c7a52-3d0e-4b8e-9a51-0c8f2e7d4b19")
CATALOG_PATH = Path(__file__).with_name("foods.yaml")


class Names(msgspec.Struct, frozen=True):
    de: str
    en: str


class ShelfLife(msgspec.Struct, frozen=True, omit_defaults=True, forbid_unknown_fields=True):
    fridge: int | None = None
    freezer: int | None = None
    pantry: int | None = None


class CatalogCategory(msgspec.Struct, frozen=True, forbid_unknown_fields=True):
    key: Category
    name: Names
    tile: tuple[str, str]


class CatalogFood(msgspec.Struct, frozen=True, forbid_unknown_fields=True):
    key: str
    name: Names
    aliases: list[str]
    category: Category
    location: StockKind
    shelf_life_days: ShelfLife
    off_categories: list[str]
    opened_days: int | None = None
    date_kind: DateKind = "best_before"
    short: Names | None = None

    @property
    def id(self) -> UUID:
        return built_in_food_id(self.key)


class Catalog(msgspec.Struct, frozen=True, forbid_unknown_fields=True):
    categories: list[CatalogCategory]
    starter: list[str]
    foods: list[CatalogFood]

    def __post_init__(self) -> None:
        keys = [food.key for food in self.foods]
        if len(set(keys)) != len(keys):
            raise ValueError("food keys must be unique")
        if missing := set(self.starter) - set(keys):
            raise ValueError(f"starter foods not in the catalog: {sorted(missing)}")
        if [c.key for c in self.categories] != list(get_args(Category)):
            raise ValueError("categories must match the Category type, in order")


def built_in_food_id(key: str) -> UUID:
    return uuid5(SPEIS_NAMESPACE, key)


def tile_label(name: str) -> str:
    letters = [char for char in name if char.isalpha()]
    return "".join(letters[:2]).capitalize() if letters else "?"


@cache
def load_catalog(path: Path = CATALOG_PATH) -> Catalog:
    return msgspec.yaml.decode(path.read_bytes(), type=Catalog)
