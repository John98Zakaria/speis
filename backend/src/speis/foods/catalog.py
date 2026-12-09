from functools import cache
from pathlib import Path
from typing import get_args
from uuid import UUID, uuid5

import msgspec

from speis.domain import Category, DateKind, StockKind, Variant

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
    icon: str
    shelf_life_days: ShelfLife
    date_kind: DateKind = "best_before"


class CatalogFood(msgspec.Struct, frozen=True, forbid_unknown_fields=True):
    key: str
    name: Names
    aliases: list[str]
    category: Category
    icon: str
    location: StockKind
    shelf_life_days: ShelfLife
    off_categories: list[str]
    off_name_words: list[str] = msgspec.field(default_factory=list)
    variants: list[Variant] = msgspec.field(default_factory=list)
    opened_days: int | None = None
    date_kind: DateKind = "best_before"
    short: Names | None = None
    pack_size: int | None = None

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


@cache
def _icons() -> tuple[dict[str, str], dict[Category, str]]:
    catalog = load_catalog()
    return {f.key: f.icon for f in catalog.foods}, {c.key: c.icon for c in catalog.categories}


def food_icon(key: str | None, category: Category) -> str:
    """A built-in food's own icon. A custom food, or one the catalog no longer has, gets its
    category's."""
    foods, categories = _icons()
    return foods.get(key or "") or categories[category]


def catalog_shelf_life(food_days: dict[str, int], category: Category, kind: str) -> int | None:
    """A built-in food's own shelf life at this kind of location. A custom food has none, so it
    gets its category's rough estimate."""
    if food_days:
        return food_days.get(kind)
    shelf_life = next(c.shelf_life_days for c in load_catalog().categories if c.key == category)
    return getattr(shelf_life, kind, None)
