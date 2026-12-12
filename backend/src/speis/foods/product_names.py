"""Catalog and brand evidence for printed product names, before fuzzy receipt search."""

from __future__ import annotations

import csv
import re
import unicodedata
from functools import cache
from itertools import pairwise
from pathlib import Path
from typing import Literal
from uuid import UUID

import msgspec

from speis.foods.catalog import built_in_food_id, load_catalog

_UMLAUTS = str.maketrans(
    {
        "ä": "ae",
        "ö": "oe",
        "ü": "ue",
        "é": "e",
        "è": "e",
        "ê": "e",
        "á": "a",
        "à": "a",
        "â": "a",
        "í": "i",
        "ó": "o",
        "ô": "o",
        "ú": "u",
        "ñ": "n",
    }
)

BrandKind = Literal["non_food", "single_food", "store_brand", "multi_food"]


def _fold(name: str) -> str:
    # The receipt printer may spell the same umlaut as either Ü or UE, and OFF data can use NFD.
    return unicodedata.normalize("NFC", name).casefold().translate(_UMLAUTS)


def words(name: str) -> tuple[str, ...]:
    return tuple(re.findall(r"[^\W_]+", _fold(name)))


def _clean_words(name: str) -> tuple[str, ...]:
    return words(_NOISE.sub(" ", name))


@cache
def _names() -> dict[tuple[str, ...], UUID | None]:
    index: dict[tuple[str, ...], UUID | None] = {}
    for food in load_catalog().foods:
        for name in (food.name.de, food.name.en, *food.aliases):
            key = words(name)
            if key:
                index[key] = food.id if index.get(key, food.id) == food.id else None
    return index


class Brand(msgspec.Struct, frozen=True, forbid_unknown_fields=True):
    aliases: list[str] = msgspec.field(default_factory=list)
    products: dict[str, list[str]] = msgspec.field(default_factory=dict)
    default: str | None = None
    allow_fallback: bool = True


class BrandRule(msgspec.Struct, frozen=True):
    products: dict[UUID, list[tuple[str, ...]]]
    default: UUID | None
    allow_fallback: bool


class RetailBrand(msgspec.Struct, frozen=True):
    kind: BrandKind
    food_id: UUID | None = None


@cache
def _curated_brands() -> dict[tuple[str, ...], BrandRule]:
    data = msgspec.yaml.decode(
        Path(__file__).with_name("brands.yaml").read_bytes(), type=dict[str, Brand]
    )
    keys = {food.key for food in load_catalog().foods}
    index: dict[tuple[str, ...], BrandRule] = {}
    for name, brand in data.items():
        targets = set(brand.products)
        if brand.default:
            targets.add(brand.default)
        if not targets or targets - keys:
            raise ValueError(f"Unknown or missing food for {name}: {targets - keys}")
        rule = BrandRule(
            products={
                built_in_food_id(key): [words(label) for label in labels]
                for key, labels in brand.products.items()
            },
            default=built_in_food_id(brand.default) if brand.default else None,
            allow_fallback=brand.allow_fallback,
        )
        for alias in (name, *brand.aliases):
            tokens = words(alias)
            if not tokens or tokens in index:
                raise ValueError(f"Empty or duplicate brand name: {alias}")
            index[tokens] = rule
    return index


@cache
def _retail_brands() -> dict[tuple[str, ...], RetailBrand]:
    keys = {food.key for food in load_catalog().foods}
    index: dict[tuple[str, ...], RetailBrand] = {}
    path = Path(__file__).with_name("retail_brands.tsv")
    with path.open(encoding="utf-8") as file:
        for row in csv.DictReader(file, delimiter="\t"):
            tokens = words(row["brand"])
            if not tokens:
                continue
            kind = msgspec.convert(row["kind"], type=BrandKind)
            food_key = row["food"].strip()
            if kind == "single_food":
                if food_key not in keys:
                    raise ValueError(f"Unknown food {food_key!r} for {row['brand']!r}")
                food_id = built_in_food_id(food_key)
            else:
                food_id = None
            index[tokens] = RetailBrand(kind=kind, food_id=food_id)
    return index


@cache
def _max_brand_tokens() -> int:
    curated = max((len(k) for k in _curated_brands()), default=0)
    retail = max((len(k) for k in _retail_brands()), default=0)
    return max(curated, retail)


def _brand_prefix[B](
    tokens: tuple[str, ...], brands: dict[tuple[str, ...], B]
) -> tuple[B, tuple[str, ...]] | None:
    """The longest brand the name starts with, and the words after it."""
    for length in range(min(len(tokens), _max_brand_tokens()), 0, -1):
        if (brand := brands.get(tokens[:length])) is not None:
            return brand, tokens[length:]
    return None


# Product-title words that reliably indicate a non-food item (cosmetics, cleaning, housewares).
# Matched against the folded title, so umlauts are spelled out.
_NONFOOD_TITLE = re.compile(
    r"(?:^|[\s,./()\-_>])(?:shampoo|duschgel|duschbad|badezusatz|schaumbad|zahnpasta|zahncreme|"
    r"zahncr\.?|zahnbuerste|mundspuelung|waschmittel|weichspueler|spuelmittel|geschirrspuel|"
    r"allzweckreiniger|badreiniger|glasreiniger|toilettenpapier|toipa|kuechentuecher|kuechenrolle|"
    r"taschentuecher|handseife|fluessigseife|kernseife|seife|handcreme|koerperlotion|bodylotion|"
    r"gesichtscreme|feuchtigkeitscreme|sonnencreme|sonnenmilch|lippenpflege|lippenbalsam|"
    r"deodorant|deospray|deoroller|parfuem|rasierer|rasierklingen|binden|tampons|slipeinlagen|"
    r"windeln|feuchttuecher|wattestaebchen|wattepads|katzenstreu|batterien?|knopfzellen?|"
    r"teelicht|duftkerze|stabkerze|stumpenkerze|streichhoelzer|muellbeutel|biomuellbeutel|"
    r"gefrierbeutel|alufolie|backpapier|frischhaltefolie|bekleidung|socken|boxershorts|t-shirt|"
    r"hoodie|beanie|handschuhe|rucksack|kuechenwaage|kuechengeraete|holz-kuechengeraete|"
    r"blumenerde|duenger|insektenspray|mueckenabwehr|nagellack|mascara|eyeliner|lippenstift|"
    r"haarspray|haargel|haarkur|conditioner|peeling|mizellen|desinfektions|putztuch|wischmopp|"
    r"entkalker|rohrreiniger|fleckentferner|wc-stein|wc-reiniger|wc-gel|wc-frisch|haaracce|"
    r"winter-access|alu\s+grillschal)(?:$|[\s,./()\-_])"
)

# Noise stripped before matching: pack sizes, weights, fat percentages, and pasta/article numbers.
_NOISE = re.compile(
    r"(?:(?:\d+\s*[x\u00d7]\s*)?\d+(?:[.,]\d+)?\s*(?:kg|mg|gr|g|ml|cl|ltr|l)\b"
    r"|\b\d+(?:[.,]\d+)?\s*%"
    r"|\bfett\s*i\.?\s*tr\.?"
    r"|\bmultipack\b"
    r"|\b\d+\s*\+\s*\d+\b"
    r"|\b\d+\s*er(?:\s*pack)?\b"
    r"|\b(?:no|nr)\.?\s*\d+\b)",
    re.IGNORECASE,
)

# Grocery qualifiers that surround a product noun without changing the food identity.
_QUALIFIERS = frozenset(
    words("""
        bio organic demeter bioland naturland frisch frischer frische frisches tk tiefgekuehlt
        tiefgekuehlte tiefgefroren classic klassik original natur naturell mild milde milder fein
        feine feiner zart zarte extra medium still stilles sprudel fettarm fettarme fettarmer light
        leicht leichte zero zuckerfrei vegan vegane veganer veganes vegetarisch vegetarische
        laktosefrei laktosefreie glutenfrei glutenfreie ungesuesst gesaeuert haltbar haltbare braun
        braune rot rote gruen gruene gelb gelbe weiss weisse schwarz schwarze klein gross jung
        mittelalt alt sanft sanfte der die das zum kochen backen braten mix pack beutel glas flasche
        packung stueck stk mini maxi xxl deutsch deutsche dt marken delikatess feinkost edelsuess
        scharf suess herzhaft herzhafte pikant geraeuchert
    """)
)


# Foods that frequently appear as flavours or scents on non-produce brands (chips, soda, cosmetics).
_FLAVOR_KEYS = """
    apples avocado bananas bell_pepper berries chili cucumber garlic ginger grapes herbs honey
    kiwi lemons mandarins mango melon onions oranges peaches pears pineapple salt spices
    strawberries tomatoes
"""
_FLAVORS = frozenset(built_in_food_id(key) for key in _FLAVOR_KEYS.split())


# Explicit 3-4 character German food head nouns safe for compound-ending matching.
_SHORT_COMPOUND_HEADS = frozenset(
    words("""
        oel tee brot mehl reis saft bier wein salz senf feta tofu mais eier keks limo cola sekt
    """)
)

_SPICE_MODIFIERS = frozenset(
    words("""
        gemahlen gerebelt ganz geschnitten granuliert getrocknet gewuerz gewuerzmischung
        gewuerzzubereitung ground whole dried seasoning
    """)
)

_DRYABLE_SPICE_WORDS = frozenset(
    words("""
        minze zwiebel zwiebeln knoblauch basilikum petersilie dill schnittlauch chili ingwer paprika
        koriander majoran thymian rosmarin salbei oregano estragon lorbeer pfeffer zimt nelken
        safran piment kurkuma muskat kardamom kuemmel kreuzkuemmel anis fenchel vanille
    """)
)

# German adjectives inflect before a noun. Receipt printers often put the bare
# adjective after it: "Tomaten stueckig" for "stückige Tomaten".
_PREPARATIONS = {
    base + ending: base
    for base in ("stueckig", "geschaelt", "gehackt", "gerieben", "passiert")
    for ending in ("", "e", "en", "er", "es", "em")
}


def _phrase(first: str, second: str) -> tuple[str, str]:
    if first in _PREPARATIONS:
        return second, _PREPARATIONS[first]
    return first, _PREPARATIONS.get(second, second)


@cache
def _phrases() -> dict[tuple[str, ...], UUID | None]:
    phrases: dict[tuple[str, ...], UUID | None] = {}
    for tokens, food in _names().items():
        if len(tokens) == 2:
            key = _phrase(tokens[0], tokens[1])
            phrases[key] = food if phrases.get(key, food) == food else None
    return phrases


def _contains_subseq(haystack: tuple[str, ...], needle: tuple[str, ...]) -> bool:
    n = len(needle)
    return any(haystack[i : i + n] == needle for i in range(len(haystack) - n + 1))


def _compound_food(word: str, *, allow_flavors: bool) -> UUID | None:
    names = _names()
    # Try the longest catalog ending first (German compound head noun).
    for offset in range(3, len(word) - 2):
        tail = word[offset:]
        if len(tail) < 5 and tail not in _SHORT_COMPOUND_HEADS:
            continue
        food = names.get((tail,))
        if food is not None and (allow_flavors or food not in _FLAVORS):
            return food
    # Handle "<cheese>scheiben" compounds such as "GOUDASCHEIBEN".
    if word.endswith("scheiben") and len(word) > 10:
        stem = word[: -len("scheiben")]
        if (food := names.get((stem,))) is not None and (allow_flavors or food not in _FLAVORS):
            return food
    return None


def _spice_from_tokens(tokens: tuple[str, ...]) -> UUID | None:
    core = tuple(word for word in tokens if word not in _SPICE_MODIFIERS)
    if not core or core == tokens:
        return None
    spices_id = built_in_food_id("spices")
    if _names().get(core) == spices_id:
        return spices_id
    if len(core) == 1 and core[0] in _DRYABLE_SPICE_WORDS:
        return spices_id
    return None


def _food_from_tokens(tokens: tuple[str, ...], *, allow_flavors: bool) -> UUID | None:
    if not tokens:
        return None
    names = _names()

    def acceptable(food: UUID | None) -> UUID | None:
        return food if (allow_flavors or food not in _FLAVORS) else None

    if (food := acceptable(names.get(tokens))) is not None:
        return food

    if allow_flavors and (spice := _spice_from_tokens(tokens)) is not None:
        return spice

    # Preparation phrases ("TOMATEN STUECKIG", "BIO TOMATEN GESCHAELT", "KAESE GERIEBEN").
    phrase_matches = {
        food
        for first, second in pairwise(tokens)
        if (food := acceptable(_phrases().get(_phrase(first, second)))) is not None
    }
    if phrase_matches:
        return phrase_matches.pop() if len(phrase_matches) == 1 else None

    # Strip leading/trailing grocery qualifiers ("Bio", "Classic", "Medium", "Frischer", ...).
    stripped = tuple(word for word in tokens if word not in _QUALIFIERS)
    if stripped and stripped != tokens:
        if (food := acceptable(names.get(stripped))) is not None:
            return food
        if allow_flavors and (spice := _spice_from_tokens(stripped)) is not None:
            return spice

    core = stripped or tokens
    if len(core) == 1:
        return _compound_food(core[0], allow_flavors=allow_flavors)

    # Multi-word product title: check unambiguous 2-word catalog phrases first.
    bigram_matches = {
        food for a, b in pairwise(core) if (food := acceptable(names.get((a, b)))) is not None
    }
    if len(bigram_matches) == 1:
        return bigram_matches.pop()

    # Single-token / compound hits across the remaining words.
    hits = {
        food
        for word in core
        if (food := names.get((word,)) or _compound_food(word, allow_flavors=True))
    }
    if len(hits) == 1:
        return acceptable(hits.pop())

    # In "Paprika-Salami" the final noun wins when all other hits are flavours.
    if hits:
        last = names.get((core[-1],)) or _compound_food(core[-1], allow_flavors=False)
        if last and last not in _FLAVORS and hits - _FLAVORS <= {last}:
            return last
    return None


def _leading_nonfood_brand(tokens: tuple[str, ...]) -> bool:
    retail = _brand_prefix(tokens, _retail_brands())
    if retail is None or retail[0].kind != "non_food":
        return False
    # A curated brand at least as long as the retail one wins.
    curated = _brand_prefix(tokens, _curated_brands())
    return curated is None or len(retail[1]) < len(curated[1])


def is_non_food_title(name: str) -> bool:
    """Title evidence independent of the brand table, also used to build that table."""
    return bool(_NONFOOD_TITLE.search(_fold(name)))


def is_non_food_product(name: str, brands: str | None = None) -> bool:
    """True when the title or brand identifies a non-food item (cosmetics, cleaning, housewares)."""
    if is_non_food_title(name):
        return True
    tokens = words(name)
    if tokens == ("kuechenhelfer",) or _leading_nonfood_brand(tokens):
        return True
    # Every brand we recognize must be a non-food brand.
    kinds: set[str] = set()
    for raw in (brands or "").split(","):
        brand = words(raw)
        if brand in _curated_brands():
            kinds.add("food")
        elif (retail := _retail_brands().get(brand)) is not None:
            kinds.add(retail.kind)
    return kinds == {"non_food"}


def _match_curated_brand(brand: BrandRule, variant: tuple[str, ...]) -> UUID | None:
    exact = _names().get(variant)
    matches = {
        food
        for food, labels in brand.products.items()
        if food == exact or any(_contains_subseq(variant, label) for label in labels)
    }
    if matches:
        return matches.pop() if len(matches) == 1 else None
    if brand.default or not brand.allow_fallback:
        return brand.default
    return _food_from_tokens(variant, allow_flavors=False)


class ProductMatch(msgspec.Struct, frozen=True):
    preferred: UUID | None
    excluded: frozenset[UUID] = frozenset()


def _brand_match(tokens: tuple[str, ...]) -> ProductMatch | None:
    """An unknown brand allows ordinary search. A known but ambiguous one excludes flavours."""
    if curated := _brand_prefix(tokens, _curated_brands()):
        food = _match_curated_brand(*curated)
    elif retail := _brand_prefix(tokens, _retail_brands()):
        brand, rest = retail
        if brand.kind in ("store_brand", "multi_food"):
            food = _food_from_tokens(rest, allow_flavors=brand.kind == "store_brand")
        else:
            food = brand.food_id
    else:
        return None
    return ProductMatch(food) if food else ProductMatch(None, _FLAVORS)


def brand_food(name: str) -> UUID | None:
    """Only boost recognized brands in typed search, leaving ordinary prefix matches alone."""
    if is_non_food_product(name):
        return None
    match = _brand_match(_clean_words(name))
    return match.preferred if match else None


def barcode_match(full_name: str, name: str, brands: str | None) -> ProductMatch | None:
    """Check the printed title for non-food evidence before matching the brand-free variety."""
    if is_non_food_product(full_name, brands):
        return None
    # A barcode may supply several brands separately. Only accept a single agreed food.
    tokens = _clean_words(name)
    probes = [tokens]
    probes.extend(
        _clean_words(f"{b.strip()} {name}") for b in (brands or "").split(",") if b.strip()
    )
    matches = [match for probe in probes if (match := _brand_match(probe))]
    if not matches:
        return ProductMatch(_food_from_tokens(tokens, allow_flavors=True))
    foods = {match.preferred for match in matches if match.preferred}
    return ProductMatch(foods.pop() if len(foods) == 1 else None)


# Till abbreviations seen on Kaufland receipts. The following words identify the food.
_KAUFLAND_PREFIX = re.compile(r"^(?:KLC|KBIO|KFAV|KGOLD|KPUR)[ .-]+", re.IGNORECASE)
# Common German supermarket receipt prefixes that strip cleanly on any store receipt.
_GENERIC_STORE_PREFIX = re.compile(r"^(?:JA!?|WS|F&G)[ .-]+", re.IGNORECASE)


def receipt_match(name: str, store: str | None = None) -> ProductMatch | None:
    """Return search hints for a receipt line, or skip search for a non-food product."""
    if is_non_food_product(name):
        return None

    tokens = _clean_words(name)
    if (food := _names().get(tokens)) is not None:
        return ProductMatch(food)

    prefixes = [_GENERIC_STORE_PREFIX]
    if store == "kaufland":
        prefixes.insert(0, _KAUFLAND_PREFIX)
    for pattern in prefixes:
        if prefix := pattern.match(name):
            food = _food_from_tokens(_clean_words(name[prefix.end() :]), allow_flavors=True)
            if food is not None:
                return ProductMatch(food)

    if match := _brand_match(tokens):
        return match
    return ProductMatch(_food_from_tokens(tokens, allow_flavors=True))
