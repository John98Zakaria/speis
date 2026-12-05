"""Barcode rules. Pure: no database, no network."""

from collections.abc import Sequence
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


def match_categories(
    tags: Sequence[str], foods: Sequence[tuple[UUID, Sequence[str]]]
) -> list[UUID]:
    """Foods whose Open Food Facts categories appear in `tags`, most specific match first.
    Open Food Facts lists a product's categories from general to specific."""
    position = {tag: i for i, tag in enumerate(tags)}
    ranked = sorted(
        (
            (max(position[tag] for tag in categories if tag in position), i, food_id)
            for i, (food_id, categories) in enumerate(foods)
            if any(tag in position for tag in categories)
        ),
        key=lambda match: (-match[0], match[1]),
    )
    return [food_id for _, _, food_id in ranked[:SUGGESTIONS]]
