"""Guessing a product's variety from its name or receipt line. Pure: no database."""

import re
import unicodedata

from msgspec import Struct

_UMLAUTS = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"})
_MIN_ABBREVIATION = 3


class Flavor(Struct, frozen=True, forbid_unknown_fields=True):
    """A variety a product name may name, such as Erdbeere. `words` are the starts it is written
    with: a word that starts with one, or a receipt's abbreviation of one ("ERD."), names it."""

    name: str
    words: list[str]


def words(text: str) -> list[str]:
    """Lowercase words with umlauts spelled out, as receipts write them: "Käse" is "kaese"."""
    folded = unicodedata.normalize("NFKD", text.lower().translate(_UMLAUTS))
    return re.findall(r"[a-z0-9]+", folded.encode("ascii", "ignore").decode())


def _names(word: str, start: str) -> bool:
    """`word` is `start` written out ("erdbeerjoghurt") or abbreviated ("erd")."""
    return word.startswith(start) or (len(word) >= _MIN_ABBREVIATION and start.startswith(word))


def guess_variant(
    text: str, food_names: list[str], food_variants: list[str], flavors: list[Flavor]
) -> str | None:
    """The variety `text` names for this food, or None. One of the food's own varieties counts
    when its words appear in order ("TYPE 405"). A flavor counts unless the word is the food's
    own name, so "ERDBEEREN" is the fruit and not a strawberry variety of it."""
    found = words(text)
    joined = f" {' '.join(found)} "
    for variant in food_variants:
        if f" {' '.join(words(variant))} " in joined:
            return variant
    own = {start for name in food_names for start in words(name)}
    for word in found:
        if any(_names(word, start) for start in own):
            continue
        for flavor in flavors:
            if any(_names(word, start) for start in flavor.words):
                return flavor.name
    return None
