"""Paint over the header of each corpus photo: everything above its first item row.

    uv run python scripts/blank_header.py <out-dir>

For each photo receipt of tests/receipts/corpus it writes <out-dir>/<receipt>/1.jpg … with the
first image upright and white above the first row of its expected.json (store name, logo,
address gone), the other screenshots copied as they are. Then it reads each blanked receipt the
way the photo route does and prints `same` when it gives exactly the names and units of its
expected.json (the store aside), `diff` with the rows that differ, or `rejected`.
"""

import json
import re
import sys
from difflib import SequenceMatcher
from io import BytesIO
from pathlib import Path

import msgspec
from PIL import Image, ImageDraw, ImageOps

from speis.receipts import photo
from speis.receipts.lines import NotAReceipt
from speis.receipts.stores import PHOTO_PARSERS, parse_receipt

CORPUS = Path(__file__).parents[1] / "tests" / "receipts" / "corpus"
# A word that names the store, wherever it stands: the footer's `ALDI SÜD`, `K-U-N-D-E-N-B-E-L-E-G`.
STORE = re.compile(r"ALDI|S[UÜ]D\b|REWE|EDEKA|E.?CENTER|PATSCHULL|KAUFLAND|K-?U-?N-?D-?E-?N", re.I)


def paint_store_words(image: Image.Image, read: photo.Read) -> Image.Image:
    out = image.copy()
    draw = ImageDraw.Draw(out)
    for text, box in read.boxes:
        if STORE.search(text):
            # The box's own corners, so a tilted word does not take the rows beside it along.
            draw.polygon(
                [(float(x), float(y)) for x, y in box], fill="white", outline="white", width=4
            )
    return out


def upright_image(content: bytes) -> tuple[Image.Image, photo.Read]:
    """The image as photo.upright() turns it, and its OCR."""
    image = ImageOps.exif_transpose(Image.open(BytesIO(content))).convert("RGB")
    image.thumbnail((photo.LONG_EDGE, photo.LONG_EDGE))
    read = photo.ocr(image)
    if photo.sideways(read.boxes):
        image = image.rotate(90, expand=True)
        read = photo.ocr(image)
    if read.score < photo.SURE:
        turned = image.rotate(180)
        other = photo.ocr(turned)
        if other.score > read.score:
            image, read = turned, other
    return image, read


def first_row_box(read: photo.Read, name: str) -> object:
    squeeze = name.replace(" ", "").upper()
    best = max(
        read.boxes,
        key=lambda tb: SequenceMatcher(None, tb[0].replace(" ", "").upper(), squeeze).ratio(),
    )
    return best[1]


def blank(image: Image.Image, box: object) -> Image.Image:
    """White above the line through the box's top edge, extended across the image."""
    (x0, y0), (x1, y1), _, _ = box
    slope = (y1 - y0) / max(x1 - x0, 1)
    margin = 4
    left = y0 - slope * x0 - margin
    right = y0 + slope * (image.width - x0) - margin
    out = image.copy()
    ImageDraw.Draw(out).polygon(
        [(0, 0), (image.width, 0), (image.width, right), (0, left)], fill="white"
    )
    return out


def main(out: Path) -> None:
    for receipt in sorted(p for p in CORPUS.iterdir() if (p / "1.jpg").exists()):
        rows = json.loads((receipt / "expected.json").read_text())["rows"]
        target = out / receipt.name
        target.mkdir(parents=True, exist_ok=True)
        pages = sorted(
            (p for p in receipt.iterdir() if p.stem.isdigit()), key=lambda p: int(p.stem)
        )
        image, read = upright_image(pages[0].read_bytes())
        image = blank(image, first_row_box(read, rows[0]["name"]))
        paint_store_words(image, read).save(target / "1.jpg", quality=92)
        for page in pages[1:]:
            image, read = upright_image(page.read_bytes())
            paint_store_words(image, read).save(target / page.name, quality=92)
        blanked = [(target / p.name).read_bytes() for p in pages]
        try:
            parsed = parse_receipt(photo.photo_text(blanked), PHOTO_PARSERS)
        except NotAReceipt:
            print(f"{receipt.name}: rejected", flush=True)
            continue
        read = [{k: r[k] for k in ("name", "units")} for r in msgspec.to_builtins(parsed.lines)]
        want = [{k: r[k] for k in ("name", "units")} for r in rows]
        if read == want:
            print(f"{receipt.name}: same ({parsed.store})", flush=True)
        else:
            lost = [r for r in want if r not in read]
            extra = [r for r in read if r not in want]
            print(
                f"{receipt.name}: diff ({parsed.store})\n"
                f"  expected only: {lost}\n  read only: {extra}",
                flush=True,
            )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
