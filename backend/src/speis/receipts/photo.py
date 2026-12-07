"""A receipt photo as text. Runs in a worker process like `pdf.py`, and only the worker imports
the OCR engine: it holds about 600 MB while it reads."""

from collections.abc import Iterable
from io import BytesIO
from typing import Any

from msgspec import Struct
from PIL import Image, ImageOps, UnidentifiedImageError

# A 48 MP phone photo is 8000 x 6000. More than that is no photo of a receipt.
MAX_PIXELS = 50_000_000
# The long edge OCR reads. A receipt line of a whole-receipt photo stays about 20 px tall.
LONG_EDGE = 2000

_engine: Any = None


class NotAnImage(Exception):
    """Pillow could not read the upload."""


class TooLarge(Exception):
    """The image has more pixels than a phone photo."""


class Word(Struct, frozen=True):
    """A box of text that OCR found: its left edge, its vertical middle and its height."""

    text: str
    x: float
    y: float
    height: float


def photo_text(content: bytes) -> str:
    """The receipt's lines as text. The engine loads its models once per worker process."""
    global _engine
    try:
        image = Image.open(BytesIO(content))
        if image.width * image.height > MAX_PIXELS:
            raise TooLarge
        image.draft("RGB", (LONG_EDGE, LONG_EDGE))
        image = ImageOps.exif_transpose(image).convert("RGB")
    except TooLarge:
        raise
    except Image.DecompressionBombError as error:
        raise TooLarge from error
    except (UnidentifiedImageError, OSError, ValueError) as error:
        raise NotAnImage from error
    image.thumbnail((LONG_EDGE, LONG_EDGE))
    if _engine is None:
        from rapidocr import RapidOCR

        _engine = RapidOCR()
    result = _engine(image)
    if result.boxes is None:
        return ""
    return rows(word(text, box) for text, box in zip(result.txts, result.boxes, strict=True))


def word(text: str, box: Any) -> Word:
    """A word from its box's corners, clockwise from the top left. A tilted box is taller than
    its text, so the height is that of its left and right edges."""
    (x0, y0), (_, y1), (_, y2), (x3, y3) = box
    return Word(
        text,
        x=float(min(x0, x3)),
        y=float(y0 + y1 + y2 + y3) / 4,
        height=float(y3 - y0 + y2 - y1) / 2,
    )


def rows(words: Iterable[Word]) -> str:
    """The words as lines, top to bottom, each left to right with two spaces between boxes like
    the columns of a PDF. A word is on a line when its middle is less than half the shorter
    height from the line's first word: on a tilted photo a price sits a few pixels off its name,
    and the next line is almost a whole height away."""
    lines: list[list[Word]] = []
    for word in sorted(words, key=lambda word: word.y):
        first = lines[-1][0] if lines else None
        if first and abs(word.y - first.y) < min(word.height, first.height) / 2:
            lines[-1].append(word)
        else:
            lines.append([word])
    return "\n".join(
        "  ".join(word.text for word in sorted(line, key=lambda word: word.x)) for line in lines
    )
