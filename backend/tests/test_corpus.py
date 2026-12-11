"""Every real receipt in tests/receipts/corpus reads exactly as its expected.json says: a PDF's
text through the PDF parsers, images through the photo route with the real OCR. The README there
says how to add one."""

import json
import re
from difflib import SequenceMatcher
from io import BytesIO
from pathlib import Path
from typing import Any

import msgspec
import pytest
from PIL import Image, ImageDraw, ImageOps

from speis.receipts import photo
from speis.receipts.stores import PARSERS, PHOTO_PARSERS, parse_receipt
from tests.conftest import MakeUser
from tests.stock_helpers import Home

CORPUS = Path(__file__).parent / "receipts" / "corpus"
RECEIPTS = sorted(path for path in CORPUS.iterdir() if path.is_dir())
TEXTS = [receipt for receipt in RECEIPTS if (receipt / "receipt.txt").exists()]
IMAGES = [receipt for receipt in RECEIPTS if receipt not in TEXTS]
PHOTO_TEXTS = [receipt for receipt in TEXTS if receipt.name.split("-", 1)[0] in PHOTO_PARSERS]
STORE_WORDS = re.compile(
    r"ALDI|S[UÜ]D\b|REWE|EDEKA|E.?CENTER|PATSCHULL|KAUFLAND|K-?U-?N-?D-?E-?N", re.I
)


def expected(receipt: Path) -> dict[str, Any]:
    return json.loads((receipt / "expected.json").read_text())


def images(receipt: Path) -> list[bytes]:
    """The receipt's images in upload order: 1.jpg, 2.jpg …"""
    paths = sorted((p for p in receipt.iterdir() if p.stem.isdigit()), key=lambda p: int(p.stem))
    return [path.read_bytes() for path in paths]


@pytest.fixture
async def anna(make_user: MakeUser) -> Home:
    return await Home.of(await make_user("Anna"))


@pytest.mark.parametrize("receipt", TEXTS, ids=lambda receipt: receipt.name)
def test_the_text_of_a_receipt_reads_as_expected(receipt: Path) -> None:
    parsed = parse_receipt((receipt / "receipt.txt").read_text(), PARSERS)

    assert parsed.store == receipt.name.split("-", 1)[0]
    assert msgspec.to_builtins({"rows": parsed.lines, "missing": parsed.missing}) == expected(
        receipt
    )


@pytest.mark.ocr
@pytest.mark.parametrize("receipt", IMAGES, ids=lambda receipt: receipt.name)
async def test_the_images_of_a_receipt_read_as_expected(anna: Home, receipt: Path) -> None:
    """About 2 s per image on one core, plus loading the models in a new worker."""
    response = await anna.read_receipt_photo(*images(receipt))

    assert response.status_code == 200, response.text
    answer = response.json()
    rows = [{key: item[key] for key in ("text", "name", "units")} for item in answer["items"]]
    assert {"rows": rows, "missing": answer["missing"]} == expected(receipt)


def products(receipt: str) -> list[tuple[str, int]]:
    """The rows with a key, each name without spaces: OCR spaces a name its own way, such as
    `W. SUESS SCHOKO` for the eBon's `W.SUESS SCHOKO`."""
    rows = expected(CORPUS / receipt)["rows"]
    return [(row["name"].replace(" ", ""), row["units"]) for row in rows if row["text"]]


def test_a_photo_of_a_rewe_receipt_reads_the_rows_of_its_ebon() -> None:
    assert products("rewe-sideways") == products("rewe-paper-ebon")


# The PDF prints counter goods by their category, so only the screenshots name them.
COUNTER_GOODS = {"CHARRUMPSTEAK", "HOFGLUECBRATWZG", "SALAMEMILANO"}


def test_the_screenshots_of_an_edeka_receipt_read_every_product_of_its_pdf() -> None:
    screenshots = [row for row in products("edeka-b") if row[0] not in COUNTER_GOODS]

    assert screenshots == products("edeka-b-ebon")


@pytest.mark.parametrize("receipt", PHOTO_TEXTS, ids=lambda receipt: receipt.name)
def test_the_text_of_a_receipt_reads_without_its_header(receipt: Path) -> None:
    lines = (receipt / "receipt.txt").read_text().splitlines()
    eur = next(i for i, line in enumerate(lines) if line.strip() == "EUR")
    parsed = parse_receipt("\n".join(lines[eur + 1 :]), PHOTO_PARSERS)

    assert parsed.store == receipt.name.split("-", 1)[0]
    assert msgspec.to_builtins({"rows": parsed.lines, "missing": parsed.missing}) == expected(
        receipt
    )


def _upright(content: bytes) -> tuple[Image.Image, photo.Read]:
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


def _blank_above(image: Image.Image, box: Any) -> Image.Image:
    (x0, y0), (x1, y1), _, _ = box
    slope = (y1 - y0) / max(x1 - x0, 1)
    left = y0 - slope * x0 - 4
    right = y0 + slope * (image.width - x0) - 4
    out = image.copy()
    ImageDraw.Draw(out).polygon(
        [(0, 0), (image.width, 0), (image.width, right), (0, left)], fill="white"
    )
    return out


def _paint_store_words(image: Image.Image, read: photo.Read) -> bytes:
    out = image.copy()
    draw = ImageDraw.Draw(out)
    for text, box in read.boxes:
        if STORE_WORDS.search(text):
            draw.polygon(
                [(float(x), float(y)) for x, y in box], fill="white", outline="white", width=4
            )
    buf = BytesIO()
    out.save(buf, "PNG")
    return buf.getvalue()


def _blank_header(receipt: Path, first_name: str) -> list[bytes]:
    pages = images(receipt)
    first, read = _upright(pages[0])
    squeeze = first_name.replace(" ", "").upper()
    _, box = max(
        read.boxes,
        key=lambda tb: SequenceMatcher(None, tb[0].replace(" ", "").upper(), squeeze).ratio(),
    )
    blanked = [_paint_store_words(_blank_above(first, box), read)]
    for page in pages[1:]:
        image, page_read = _upright(page)
        blanked.append(_paint_store_words(image, page_read))
    return blanked


@pytest.mark.ocr
@pytest.mark.parametrize("receipt", IMAGES, ids=lambda receipt: receipt.name)
async def test_a_photo_of_a_receipt_reads_with_its_header_painted_out(
    anna: Home, receipt: Path
) -> None:
    want = expected(receipt)
    response = await anna.read_receipt_photo(*_blank_header(receipt, want["rows"][0]["name"]))

    assert response.status_code == 200, response.text
    answer = response.json()
    assert answer["store"] == receipt.name.split("-", 1)[0]
    assert answer["missing"] == want["missing"]
    if answer["store"] == "aldi":
        assert [(item["text"], item["units"]) for item in answer["items"]] == [
            (row["text"], row["units"]) for row in want["rows"]
        ]
    else:
        rows = [{key: item[key] for key in ("text", "name", "units")} for item in answer["items"]]
        assert rows == want["rows"]
