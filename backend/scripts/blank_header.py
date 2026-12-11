"""Paint over the header of each corpus photo: everything above its first item row.

    uv run python scripts/blank_header.py <out-dir>

For each photo receipt of tests/receipts/corpus it writes <out-dir>/<receipt>/1.png … upright,
white above the first row of its expected.json (store name, logo, address gone) and over every
word naming the store. Then it reads each blanked receipt the way the photo route does and
prints `same` when it gives exactly the names and units of its expected.json, `diff` with the
rows that differ, or `rejected`. tests/test_corpus.py reads the same pages.
"""

import json
import re
import sys
from difflib import SequenceMatcher
from io import BytesIO
from pathlib import Path
from typing import Any

import msgspec
from PIL import ImageDraw

from speis.receipts import photo
from speis.receipts.lines import NotAReceipt
from speis.receipts.stores import PHOTO_PARSERS, parse_receipt

CORPUS = Path(__file__).parents[1] / "tests" / "receipts" / "corpus"
# A word that names the store, wherever it stands: the footer's `ALDI SÜD`, `K-U-N-D-E-N-B-E-L-E-G`.
STORE = re.compile(r"ALDI|S[UÜ]D\b|REWE|EDEKA|E.?CENTER|PATSCHULL|KAUFLAND|K-?U-?N-?D-?E-?N", re.I)


def blanked_pages(receipt: Path) -> list[bytes]:
    """The receipt's pages upright as PNG, the first white above its first row, each with the
    words naming the store painted over."""
    first_row = json.loads((receipt / "expected.json").read_text())["rows"][0]["name"]
    paths = sorted((p for p in receipt.iterdir() if p.stem.isdigit()), key=lambda p: int(p.stem))
    pages = []
    for i, path in enumerate(paths):
        image, read = photo.upright_image(path.read_bytes())
        draw = ImageDraw.Draw(image)
        if i == 0:
            _paint_above(draw, image.width, read, first_row)
        for text, box in read.boxes:
            if STORE.search(text):
                # The box's own corners, so a tilted word does not take the rows beside it along.
                draw.polygon([(float(x), float(y)) for x, y in box], fill="white", width=4)
        png = BytesIO()
        image.save(png, "PNG")
        pages.append(png.getvalue())
    return pages


def _box_of(read: photo.Read, name: str) -> Any:
    squeeze = name.replace(" ", "").upper()
    _, box = max(
        read.boxes,
        key=lambda tb: SequenceMatcher(None, tb[0].replace(" ", "").upper(), squeeze).ratio(),
    )
    return box


def _paint_above(draw: ImageDraw.ImageDraw, width: int, read: photo.Read, name: str) -> None:
    """White above the first item's row, including when its price sits above its name."""
    box = _box_of(read, name)
    (x0, y0), (x1, y1), _, _ = box
    slope = (y1 - y0) / max(x1 - x0, 1)
    by_word = {photo.box_word(text, corners): corners for text, corners in read.boxes}
    first = next(word for word, corners in by_word.items() if corners is box)
    rows = photo.lines(by_word)
    n = next(i for i, row in enumerate(rows) if first in row)
    top = min(y - slope * x for word in rows[n] for x, y in by_word[word][:2])
    left = y0 - slope * x0 - 4
    if n and top < left:
        header = max(y - slope * x for word in rows[n - 1] for x, y in by_word[word][2:])
        if header + 4 <= top - 4:
            left = header + 4
    right = left + slope * width
    draw.polygon([(0, 0), (width, 0), (width, right), (0, left)], fill="white")


def main(out: Path) -> None:
    for receipt in sorted(p for p in CORPUS.iterdir() if (p / "1.jpg").exists()):
        pages = blanked_pages(receipt)
        target = out / receipt.name
        target.mkdir(parents=True, exist_ok=True)
        for i, page in enumerate(pages, 1):
            (target / f"{i}.png").write_bytes(page)
        try:
            parsed = parse_receipt(photo.photo_text(pages), PHOTO_PARSERS)
        except NotAReceipt:
            print(f"{receipt.name}: rejected", flush=True)
            continue
        rows = json.loads((receipt / "expected.json").read_text())["rows"]
        read = [{k: r[k] for k in ("name", "units")} for r in msgspec.to_builtins(parsed.lines)]
        want = [{k: r[k] for k in ("name", "units")} for r in rows]
        if read == want:
            print(f"{receipt.name}: same ({parsed.store})", flush=True)
            continue
        lost = [r for r in want if r not in read]
        extra = [r for r in read if r not in want]
        print(f"{receipt.name}: diff ({parsed.store})\n  expected only: {lost}\n  read: {extra}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
