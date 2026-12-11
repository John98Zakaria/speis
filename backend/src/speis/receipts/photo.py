"""Receipt photos and screenshots as text. Runs in a worker process like `pdf.py`, and only the
worker imports the OCR engine: it holds about 500 MB while it reads."""

import ctypes
import os
from collections.abc import Iterable
from heapq import nsmallest
from io import BytesIO
from math import ceil, floor
from statistics import median
from typing import Any, NamedTuple

from msgspec import Struct
from PIL import Image, ImageOps

# A 48 MP phone photo is 8000 x 6000. More than that is no photo of a receipt.
MAX_PIXELS = 50_000_000
# The long edge OCR reads. A receipt line of a whole-receipt photo stays about 20 px tall.
LONG_EDGE = 2000
# The long edge that text detection looks at. It needs about 100 MB per megapixel, and a
# 1080 x 2000 screenshot finds the same lines at 1600. At 1280 photos lose lines.
DETECT_EDGE = 1600
# A narrow receipt whose median box is under this height can lose whole rows in detection.
SMALL_PRINT = 32
# Upright, OCR is sure of nearly every box: the median score is 0.98 or more on every sample.
# Upside down it reads junk at 0.79 or less.
SURE = 0.9
# A box this close to where one screenshot meets the next was cut by it.
EDGE = 4
OCR_THREADS = min(4, os.process_cpu_count() or 1)
# glibc keeps memory that OCR freed until the worker exits. Other C libraries have no call for it.
_malloc_trim = getattr(ctypes.CDLL(None), "malloc_trim", None)

_engine: Any = None


class NotAnImage(Exception):
    """Pillow could not read the upload."""


class TooLarge(Exception):
    """The image has more pixels than a phone photo."""


class Word(Struct, frozen=True):
    """A box of text that OCR found: its middle, size, and how far its top edge falls per
    pixel to the right, 0 on a level photo."""

    text: str
    x: float
    y: float
    height: float
    slope: float = 0.0
    width: float = 0.0


class Read(NamedTuple):
    """One OCR pass: each box's text and corners, and the median score of the boxes."""

    boxes: list[tuple[str, Any]]
    score: float


def photo_text(images: list[bytes]) -> str:
    """The receipt's lines as text, from one photo or from screenshots scrolled down it in
    order. The engine loads its models once per worker process, and the worker gives back the
    memory OCR freed."""
    try:
        pages = [upright(image) for image in images]
    finally:
        if _malloc_trim:
            _malloc_trim(0)
    last = len(pages) - 1
    return "\n".join(
        stitch(
            [
                page_lines(words, height, cut_top=i > 0, cut_bottom=i < last)
                for i, (words, height) in enumerate(pages)
            ]
        )
    )


def upright(content: bytes) -> tuple[list[Word], int]:
    """What OCR finds on the image turned upright, and its height."""
    image, read = upright_image(content)
    return [box_word(text, box) for text, box in read.boxes], image.height


def upright_image(content: bytes) -> tuple[Image.Image, Read]:
    """The image turned upright, and what OCR finds on it. An upright image is read once, a
    turned one up to three times. OCR's own classifier stays off: it turns a box that it
    doubts upside down, and `0,99€` reads `366'0`."""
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
    read = ocr(image)
    if sideways(read.boxes):
        # A quarter turn counter-clockwise: a receipt whose top pointed right is upright now,
        # one whose top pointed left is upside down.
        image = image.rotate(90, expand=True)
        read = ocr(image)
    if read.score < SURE:
        turned = image.rotate(180)
        if (other := ocr(turned)).score > read.score:
            image, read = turned, other
    return image, close_read(image, read)


def close_read(image: Image.Image, read: Read) -> Read:
    """Read small print on a receipt that takes up a narrow strip of a photo. Enlarge the
    strip in overlapping bands so the detector can still see the strokes in each letter."""
    if not read.boxes:
        return read
    corners = [(float(x), float(y)) for _, box in read.boxes for x, y in box]
    xs, ys = zip(*corners, strict=True)
    height = median(box_word(text, box).height for text, box in read.boxes)
    # Few boxes on a narrow strip: the header is torn or painted off, and so may be rows.
    sparse = len(read.boxes) < 10
    if max(xs) - min(xs) > image.width / 3 or (height >= SMALL_PRINT and not sparse):
        return read
    margin = max(1, min(ceil(height / 2), 50))
    left = max(0, floor(min(xs)) - margin)
    right = min(image.width, ceil(max(xs)) + margin)
    top = max(0, floor(min(ys)) - (ceil(3 * height) if sparse else margin))
    bottom = min(image.height, ceil(max(ys)) + margin)
    step = DETECT_EDGE // 2 - 2 * margin
    boxes = []
    for start in range(top, bottom, step):
        end = min(start + step, bottom)
        band_top = max(top, start - margin)
        band_bottom = min(bottom, end + margin)
        band = image.crop((left, band_top, right, band_bottom))
        close = ocr(band.resize((band.width * 2, band.height * 2), Image.Resampling.BILINEAR))
        for text, box in close.boxes:
            box = [(float(x) / 2 + left, float(y) / 2 + band_top) for x, y in box]
            if start <= box_word(text, box).y < end:
                boxes.append((text, box))
    return Read(boxes, read.score) if len(boxes) > len(read.boxes) else read


def ocr(image: Image.Image) -> Read:
    global _engine
    if _engine is None:
        _engine = load_engine()
    result = _engine(image, use_cls=False)
    if result.boxes is None:
        return Read([], 0)
    return Read(list(zip(result.txts, result.boxes, strict=True)), median(result.scores))


def load_engine() -> Any:
    from rapidocr import RapidOCR
    from rapidocr.inference_engine.onnxruntime.main import OrtInferSession

    # ONNX keeps a memory plan for each image size it has seen, about 100 MB for each turn
    # of a sideways photo. RapidOCR has no setting for it.
    session_options = OrtInferSession._init_sess_opts

    def without_memory_pattern(cfg: Any) -> Any:
        options = session_options(cfg)
        options.enable_mem_pattern = False
        return options

    OrtInferSession._init_sess_opts = staticmethod(without_memory_pattern)
    # ONNX scales to about 4 threads on a receipt. Left to take every core, its threads
    # contend: on 22 cores a photo read about 20% slower than on 4.
    return RapidOCR(
        params={
            "EngineConfig.onnxruntime.intra_op_num_threads": OCR_THREADS,
            "Det.limit_type": "max",
            "Det.limit_side_len": DETECT_EDGE,
        }
    )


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
        width=float(x1 - x0 + x2 - x3) / 2,
    )


def lines(words: Iterable[Word]) -> list[list[Word]]:
    """The words as lines, top to bottom, each left to right. A word's level is where its row
    crosses the middle of the print. On curved paper the slant changes with the row, so wide
    boxes nearby estimate it. Boxes within half the shorter height can share a line."""
    words = list(words)
    if not words:
        return []
    slope = median(word.slope for word in words)
    middle = median(word.x for word in words)
    baseline = [word.y - slope * (word.x - middle) for word in words]
    wide = [i for i, word in enumerate(words) if word.width >= 3 * word.height]
    levels = baseline
    if len(wide) >= 5:
        levels = []
        for word, at in zip(words, baseline, strict=True):
            nearby = nsmallest(5, wide, key=lambda i: abs(baseline[i] - at))
            local = median(words[i].slope for i in nearby)
            levels.append(word.y - local * (word.x - middle))

    found: list[list[Word]] = []
    first_level = 0.0
    for level, word in sorted(zip(levels, words, strict=True), key=lambda pair: pair[0]):
        first = found[-1][0] if found else None
        if first and level - first_level < min(word.height, first.height) / 2:
            found[-1].append(word)
        else:
            found.append([word])
            first_level = level
    return [sorted(line, key=lambda word: word.x) for line in found]


def text(line: list[Word]) -> str:
    """A line with two spaces between boxes, like the columns of a PDF."""
    return "  ".join(word.text for word in line)


def page_lines(words: list[Word], height: int, *, cut_top: bool, cut_bottom: bool) -> list[str]:
    """A screenshot's lines without those cut where it meets the screenshot before or after.
    A cut line reads as junk, such as a lone `2,99€` without its name, and the next screenshot
    shows it whole."""

    def cut(word: Word) -> bool:
        return (cut_top and word.y - word.height / 2 <= EDGE) or (
            cut_bottom and word.y + word.height / 2 >= height - EDGE
        )

    return [text(line) for line in lines(words) if not any(map(cut, line))]


def stitch(pages: list[list[str]]) -> list[str]:
    """The pages as one receipt: each page without the lines that the receipt so far ends with.
    Screenshots overlap by a line or so, and the longest overlap wins, so an item bought twice
    keeps its second line when only the first is on both screenshots."""
    receipt: list[str] = []
    for page in pages:
        overlap = max(
            (
                n
                for n in range(min(len(receipt), len(page)) + 1)
                if receipt[len(receipt) - n :] == page[:n]
            ),
        )
        receipt += page[overlap:]
    return receipt
