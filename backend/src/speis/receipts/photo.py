"""A receipt photo as text. Runs in a worker process like `pdf.py`, and only the worker imports
the OCR engine: it holds about 600 MB while it reads."""

import re
from collections.abc import Iterable
from io import BytesIO
from statistics import median
from typing import Any

from msgspec import Struct
from PIL import Image, ImageOps

# A 48 MP phone photo is 8000 x 6000. More than that is no photo of a receipt.
MAX_PIXELS = 50_000_000
# The long edge OCR reads. A receipt line of a whole-receipt photo stays about 20 px tall.
LONG_EDGE = 2000
_AMOUNT = re.compile(r"-?\d+,\d\d")

_engine: Any = None


class NotAnImage(Exception):
    """Pillow could not read the upload."""


class TooLarge(Exception):
    """The image has more pixels than a phone photo."""


class Word(Struct, frozen=True):
    """A box of text that OCR found: its middle, its height, and how far its top edge falls per
    pixel to the right, 0 on a level photo."""

    text: str
    x: float
    y: float
    height: float
    slope: float = 0.0


def photo_text(content: bytes) -> str:
    """The receipt's lines as text, upright however the photo was taken. The engine loads its
    models once per worker process. An upright photo is read once, a turned one up to three
    times."""
    try:
        image = Image.open(BytesIO(content))
        if image.width * image.height > MAX_PIXELS:
            raise TooLarge
        image.draft("RGB", (LONG_EDGE, LONG_EDGE))
        image = ImageOps.exif_transpose(image).convert("RGB")
    except Image.DecompressionBombError as error:
        raise TooLarge from error
    except (OSError, ValueError) as error:
        raise NotAnImage from error
    image.thumbnail((LONG_EDGE, LONG_EDGE))
    boxes = ocr(image)
    if sideways(boxes):
        # A quarter turn counter-clockwise: a receipt whose top pointed right is upright now,
        # one whose top pointed left is upside down.
        image = image.rotate(90, expand=True)
        boxes = ocr(image)
    text = lines(boxes)
    return lines(ocr(image.rotate(180))) if upside_down(text) else text


def ocr(image: Image.Image) -> list[tuple[str, Any]]:
    """Each box of text that OCR found, with its corners."""
    global _engine
    if _engine is None:
        from rapidocr import RapidOCR

        _engine = RapidOCR()
    result = _engine(image)
    if result.boxes is None:
        return []
    return list(zip(result.txts, result.boxes, strict=True))


def lines(boxes: list[tuple[str, Any]]) -> str:
    """The boxes as the receipt's lines."""
    return rows(box_word(text, box) for text, box in boxes)


def sideways(boxes: list[tuple[str, Any]]) -> bool:
    """True when most boxes of three characters or more are taller than wide. OCR cuts text
    that runs down the photo into a box per letter or two, so short boxes say nothing."""
    tall = [
        max(y for _, y in box) - min(y for _, y in box)
        > max(x for x, _ in box) - min(x for x, _ in box)
        for text, box in boxes
        if len(text) >= 3
    ]
    return sum(tall) * 2 > len(tall)


def upside_down(text: str) -> bool:
    """True when more lines start with an amount than end with one. Upside down, OCR still turns
    each box to read it, but the lines come bottom to top and right to left, so the price that
    ends a line starts it."""
    score = 0
    for line in text.splitlines():
        boxes = line.split("  ")
        if len(boxes) > 1:
            score += bool(_AMOUNT.search(boxes[0])) - bool(_AMOUNT.search(boxes[-1]))
    return score > 0


def box_word(text: str, box: Any) -> Word:
    """A word from its box's corners, clockwise from the top left. A tilted box is taller than
    its text, so the height is that of its left and right edges."""
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = box
    return Word(
        text,
        x=float(x0 + x1 + x2 + x3) / 4,
        y=float(y0 + y1 + y2 + y3) / 4,
        height=float(y3 - y0 + y2 - y1) / 2,
        slope=float(y1 - y0) / max(float(x1 - x0), 1),
    )


def rows(words: Iterable[Word]) -> str:
    """The words as lines, top to bottom, each left to right with two spaces between boxes like
    the columns of a PDF. On a tilted photo a line runs at a slant, so a word's level is its
    middle with the slant of the photo's median box taken out. A word is on a line when its
    level is less than half the shorter height from the line's first word: a price sits a few
    pixels off its name, and the next line is almost a whole height away."""
    words = list(words)
    slope = median(word.slope for word in words) if words else 0

    def level(word: Word) -> float:
        return word.y - slope * word.x

    lines: list[list[Word]] = []
    for word in sorted(words, key=level):
        first = lines[-1][0] if lines else None
        if first and abs(level(word) - level(first)) < min(word.height, first.height) / 2:
            lines[-1].append(word)
        else:
            lines.append([word])
    return "\n".join(
        "  ".join(word.text for word in sorted(line, key=lambda word: word.x)) for line in lines
    )
