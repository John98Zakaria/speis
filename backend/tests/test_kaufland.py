import re
from pathlib import Path

import pytest

from speis.receipts.kaufland import parse_kaufland

FIXTURES = Path(__file__).parent / "fixtures"
WEIGHT = re.compile(r"\d+,\d{3} KG")


# Real eBons, cut at `Summe`: the weighed items each prints, and how many rows and units it reads.
@pytest.mark.parametrize(
    ("fixture", "weighed", "rows", "total"),
    [
        ("kaufland-1.txt", ["KARTOFFELN DEA KG", "FLEISCHTOMATEN KG", "ZUCCHINI KG"], 36, 40),
        ("kaufland-2.txt", [], 62, 92),
        ("kaufland-3.txt", ["CLEMEN/MANDARIN", "WS HÜFTSTEAK", "BANANE CHIQUITA"], 30, 34),
        ("kaufland-4.txt", ["RUMPSTEAK PFEFFER"], 41, 52),
        ("kaufland-5.txt", ["GALLUS GRAND CRU", "ÄPFEL"], 29, 33),
    ],
)
def test_a_weighed_item_keeps_its_name_without_its_weight(
    fixture: str, weighed: list[str], rows: int, total: int
) -> None:
    lines = parse_kaufland((FIXTURES / fixture).read_text()).lines
    units = {line.text: line.units for line in lines}

    assert [line.text for line in lines if WEIGHT.search(line.text)] == []
    assert {name: units.get(name) for name in weighed} == dict.fromkeys(weighed, 1)
    assert (len(lines), sum(line.units for line in lines)) == (rows, total)
