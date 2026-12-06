"""Barcode rules. Pure: no database, no network."""

from collections.abc import Sequence
from typing import NamedTuple
from uuid import UUID

SUGGESTIONS = 3


def _check_digit(body: str) -> int:
    """GS1 check digit: weights 3 and 1 from the right."""
    total = sum(int(digit) * (3 if i % 2 == 0 else 1) for i, digit in enumerate(reversed(body)))
    return (10 - total % 10) % 10


def _upc_e_to_upc_a(code: str) -> str:
    number_system, digits = code[0], code[1:7]
    last = digits[5]
    if last in "012":
        manufacturer = digits[0:2] + last + "00"
        product = "00" + digits[2:5]
    elif last == "3":
        manufacturer = digits[0:3] + "00"
        product = "000" + digits[3:5]
    elif last == "4":
        manufacturer = digits[0:4] + "0"
        product = "0000" + digits[4]
    else:
        manufacturer = digits[0:5]
        product = "0000" + last
    return number_system + manufacturer + product


def is_valid_barcode(code: str) -> bool:
    """EAN-8, UPC-A (12 digits), or EAN-13 with a correct check digit, or a UPC-E code."""
    if not code.isascii() or not code.isdigit() or len(code) not in (8, 12, 13):
        return False
    if _check_digit(code[:-1]) == int(code[-1]):
        return True
    return (
        len(code) == 8 and code[0] in "01" and _check_digit(_upc_e_to_upc_a(code)) == int(code[-1])
    )


class OffFood(NamedTuple):
    """What the matcher knows about a food. A food with `name_words` matches only a product whose
    name holds one of them: Proteinpudding shares Open Food Facts' categories with Pudding and
    differs only in the name. A product in one of `not_categories` never matches: ground allspice
    is filed under `en:chili-peppers` as well as `en:spices`, and is no fresh chili.
    `fallback_words` name the food when no food matches by category: many spice jars on Open
    Food Facts have no categories at all, only a name such as "Koriander"."""

    id: UUID
    categories: Sequence[str]
    name_words: Sequence[str]
    not_categories: Sequence[str] = ()
    fallback_words: Sequence[str] = ()


def match_categories(
    tags: Sequence[str], product_name: str, foods: Sequence[OffFood]
) -> list[UUID]:
    """Foods whose Open Food Facts categories appear in `tags`. A food matched by a name word comes
    first, then the most specific category; Open Food Facts lists a product's categories from
    general to specific. When no food matches by category, the foods whose fallback words appear
    in the product name, in catalog order."""
    position = {tag: i for i, tag in enumerate(tags)}
    name = product_name.casefold()
    ranked = sorted(
        (
            (
                bool(food.name_words),
                max(position[tag] for tag in food.categories if tag in position),
                i,
                food.id,
            )
            for i, food in enumerate(foods)
            if any(tag in position for tag in food.categories)
            and not any(tag in position for tag in food.not_categories)
            and (not food.name_words or any(word in name for word in food.name_words))
        ),
        key=lambda match: (not match[0], -match[1], match[2]),
    )
    if ranked:
        return [food_id for _, _, _, food_id in ranked[:SUGGESTIONS]]
    return [food.id for food in foods if any(word in name for word in food.fallback_words)][
        :SUGGESTIONS
    ]
