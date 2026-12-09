from typing import TYPE_CHECKING, Annotated, Literal, cast

from msgspec import Meta, Struct, structs

Locale = Literal["de", "en"]
Role = Literal["owner", "member"]
LocationKind = Literal["fridge", "freezer", "pantry", "other"]
StockKind = Literal["fridge", "freezer", "pantry"]
Level = Literal["full", "half", "low"]
DateKind = Literal["use_by", "best_before"]
Category = Literal[
    "dairy",
    "cheese",
    "meat",
    "fish",
    "vegetables",
    "fruit",
    "bread",
    "frozen",
    "leftovers",
    "pantry",
    "spices",
    "canned",
    "spreads",
    "sauces",
    "snacks",
    "drinks",
    "petfood",
]

VARIANT_LENGTH = 40
Variant = Annotated[str, Meta(max_length=VARIANT_LENGTH)]
"""A food's flavor or variety, such as "Schoko". Structs that carry one inherit
`NormalizesVariant`, so inside it has one space between words and is never empty."""


def normalize_variant(text: str | None) -> str | None:
    """A variant as it is stored and compared: one space between words, and None for no text."""
    return None if text is None else " ".join(text.split()) or None


class NormalizesVariant:
    """Mixed into a Struct with a `variant` field: normalizes it as the struct is decoded. Not a
    Struct itself, so each struct keeps `variant` where its own fields put it."""

    __slots__ = ()

    if TYPE_CHECKING:
        variant: Variant | None

    def __post_init__(self) -> None:
        structs.force_setattr(cast("Struct", self), "variant", normalize_variant(self.variant))
