from typing import Literal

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
    "canned",
    "spreads",
    "sauces",
    "snacks",
    "drinks",
]
