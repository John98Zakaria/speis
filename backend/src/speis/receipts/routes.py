from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

import anyio
import anyio.to_process
from litestar import Controller, post
from litestar.datastructures import UploadFile
from litestar.di import NamedDependency
from litestar.enums import RequestEncodingType
from litestar.exceptions import ClientException
from litestar.params import Body, FromPath
from msgspec import Struct
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from speis.barcodes.routes import Known, Resolution, Suggested, Unknown
from speis.barcodes.rules import SUGGESTIONS
from speis.db.models import ReceiptAlias
from speis.foods.terms import guess_variants, search_foods
from speis.receipts.lines import AmountMissing, ItemsMissing, NotAReceipt
from speis.receipts.pdf import NotAPdf, TooManyPages, pdf_text
from speis.receipts.photo import NotAnImage, TooLarge, photo_text
from speis.receipts.stores import PARSERS, PHOTO_PARSERS, Parser, parse_receipt

MAX_BYTES = 2 * 1024 * 1024
READ_SECONDS = 10
# The phone sends each image shrunk to 2000 px as JPEG, well under 1 MB: a photo, or the
# screenshots of a receipt that a store app shows only on screen, 3 to 5 of them.
MAX_PHOTO_BYTES = 16 * 1024 * 1024
MAX_IMAGES = 8
# OCR of an upright image takes about 2 s on one core, and one taken sideways or upside down
# is read up to three times.
OCR_SECONDS = 90
# OCR holds hundreds of MB (see photo.py), so one photo is read at a time and the others wait
# their turn.
OCR_LIMITER = anyio.CapacityLimiter(1)
# Each distinct line is one search. A big shop fills well under a hundred.
MAX_LINES = 200


@dataclass
class ReceiptUpload:
    file: UploadFile


@dataclass
class PhotoUpload:
    """Every image in one `file` field, in the order the user picked them."""

    file: list[UploadFile]


class NotFood(Struct, tag="not_food"):
    """The household marked this line as not food."""


class ReceiptItem(Struct):
    """`text` is the key to link, `name` what the receipt printed. A line without a key, such as
    a category of counter goods, is never linked and always needs a food picked."""

    text: str | None
    name: str
    units: int
    match: Resolution | NotFood


class Receipt(Struct):
    """`missing` says what the receipt itself shows was not read."""

    items: list[ReceiptItem]
    missing: ItemsMissing | AmountMissing | None


async def in_worker[T](
    read: Callable[[T], str],
    content: T,
    seconds: float,
    unreadable: tuple[type[Exception], str],
    too_large: type[Exception],
    limiter: anyio.CapacityLimiter | None = None,
) -> str:
    """The text `read` finds in an upload. A crafted file can keep a reader busy for days, so
    it runs in a worker process that is killed after `seconds`. Waiting for a free worker
    counts too."""
    error_type, code = unreadable
    try:
        with anyio.fail_after(seconds):
            return await anyio.to_process.run_sync(read, content, cancellable=True, limiter=limiter)
    except error_type as error:
        raise ClientException(code, status_code=422) from error
    except (too_large, TimeoutError) as error:
        raise ClientException("receipt_too_large", status_code=413) from error


async def read_pdf(content: bytes) -> str:
    """The receipt's text, read within READ_SECONDS."""
    return await in_worker(pdf_text, content, READ_SECONDS, (NotAPdf, "not_a_pdf"), TooManyPages)


async def read_photo(images: list[bytes]) -> str:
    """The text of the images, one OCR at a time. Waiting for the photo ahead of it counts
    towards OCR_SECONDS."""
    if len(images) > MAX_IMAGES:
        raise ClientException("receipt_too_large", status_code=413)
    return await in_worker(
        photo_text, images, OCR_SECONDS, (NotAnImage, "not_an_image"), TooLarge, OCR_LIMITER
    )


class ReceiptsController(Controller):
    path = "/receipts"

    @post("", status_code=200, request_max_body_size=MAX_BYTES)
    async def read(
        self,
        household_id: FromPath[UUID],
        data: Annotated[ReceiptUpload, Body(media_type=RequestEncodingType.MULTI_PART)],
        db_session: NamedDependency[AsyncSession],
    ) -> Receipt:
        """The receipt's items, each with the food it most likely is. Stores nothing. A body over
        2 MB answers 413 before it is read, and so does a PDF with more pages or distinct
        lines than a receipt, or one that takes too long to read."""
        content = await data.file.read()
        text = await read_pdf(content)
        if not text.strip():
            raise ClientException("scanned_receipt", status_code=422)
        return await match_receipt(db_session, household_id, text, PARSERS)

    @post("/photo", status_code=200, request_max_body_size=MAX_PHOTO_BYTES)
    async def photo(
        self,
        household_id: FromPath[UUID],
        data: Annotated[PhotoUpload, Body(media_type=RequestEncodingType.MULTI_PART)],
        db_session: NamedDependency[AsyncSession],
    ) -> Receipt:
        """The items of a photo of a paper receipt, or of the screenshots of one receipt, like a
        PDF's. Stores nothing and keeps no image. A body over 16 MB answers 413 before it is
        read, and so do more than 8 images, an image with more pixels than a phone photo, or
        images that take too long to read."""
        text = await read_photo([await file.read() for file in data.file])
        return await match_receipt(db_session, household_id, text, PHOTO_PARSERS)


async def match_receipt(
    db: AsyncSession, household_id: UUID, text: str, parsers: tuple[Parser, ...]
) -> Receipt:
    """The receipt's items as the first of `parsers` that knows the store reads them, each with
    the food its alias links or a search on its name finds."""
    try:
        parsed = parse_receipt(text, parsers)
    except NotAReceipt as error:
        raise ClientException("unsupported_receipt", status_code=422) from error
    names = {line.text: line.name for line in parsed.lines if line.text is not None}
    if len(names) > MAX_LINES:
        raise ClientException("receipt_too_large", status_code=413)
    rows = await db.execute(
        select(ReceiptAlias.text, ReceiptAlias.food_id, ReceiptAlias.variant).where(
            ReceiptAlias.household_id == household_id,
            ReceiptAlias.text.in_(names),
        )
    )
    aliases = {text: (food_id, variant) for text, food_id, variant in rows}
    found = {
        text: await search_foods(db, household_id, name, SUGGESTIONS)
        for text, name in names.items()
        if text not in aliases
    }
    # The variety a line names, such as "Erdbeere" for "ALMIGHURT ERD.", for a suggested
    # line and for a known line whose link remembers none.
    guesses = await guess_variants(
        db,
        {names[text]: ids[0] for text, ids in found.items() if ids}
        | {
            names[text]: food_id
            for text, (food_id, variant) in aliases.items()
            if food_id is not None and variant is None
        },
    )
    matches: dict[str, Resolution | NotFood] = {}
    for text, (food_id, variant) in aliases.items():
        matches[text] = (
            NotFood()
            if food_id is None
            else Known(food_id, variant, guessed_variant=guesses.get(names[text]))
        )
    for text, ids in found.items():
        matches[text] = (
            Suggested(food_ids=ids, product=None, guessed_variant=guesses.get(names[text]))
            if ids
            else Unknown(product=None)
        )
    return Receipt(
        items=[
            ReceiptItem(
                text=line.text,
                name=line.name,
                units=line.units,
                match=Unknown(product=None) if line.text is None else matches[line.text],
            )
            for line in parsed.lines
        ],
        missing=parsed.missing,
    )
