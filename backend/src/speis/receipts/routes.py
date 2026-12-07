from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

import anyio
import anyio.to_process
import msgspec
from litestar import Controller, delete, get, post
from litestar.datastructures import UploadFile
from litestar.di import NamedDependency
from litestar.enums import RequestEncodingType
from litestar.exceptions import ClientException, NotFoundException
from litestar.params import Body, FromPath
from msgspec import Struct
from sqlalchemy import delete as sql_delete
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from speis.barcodes.routes import Known, Resolution, Suggested, Unknown
from speis.barcodes.rules import SUGGESTIONS
from speis.db.models import ReceiptAlias, WaitingReceipt
from speis.foods.terms import guess_variants, search_foods
from speis.receipts.lines import NotAReceipt, ReceiptLine
from speis.receipts.pdf import NotAPdf, TooManyPages, pdf_text
from speis.receipts.stores import ParsedReceipt, parse_receipt

MAX_BYTES = 2 * 1024 * 1024
READ_SECONDS = 10
# Each distinct line is one search. A big shop fills well under a hundred.
MAX_LINES = 200

UnreadableReason = Literal[
    "not_a_pdf", "receipt_too_large", "scanned_receipt", "unsupported_receipt"
]
STATUS: dict[UnreadableReason, int] = {
    "not_a_pdf": 422,
    "receipt_too_large": 413,
    "scanned_receipt": 422,
    "unsupported_receipt": 422,
}


@dataclass
class ReceiptUpload:
    file: UploadFile


class NotFood(Struct, tag="not_food"):
    """The household marked this line as not food."""


class ReceiptItem(Struct):
    text: str
    units: int
    match: Resolution | NotFood


class WaitingReceiptSummary(Struct):
    id: UUID
    store: str
    received_at: datetime
    lines: int


class UnreadableReceipt(Exception):
    """The content is no receipt Speis can read, and `reason` says why."""

    def __init__(self, reason: UnreadableReason) -> None:
        super().__init__(reason)
        self.reason: UnreadableReason = reason


async def read_receipt(content: bytes) -> ParsedReceipt:
    """The store and lines of a receipt PDF. A crafted PDF can keep pypdf busy for days, so it
    is read in a worker process that is killed after READ_SECONDS. Waiting for a free worker
    counts too."""
    try:
        with anyio.fail_after(READ_SECONDS):
            text = await anyio.to_process.run_sync(pdf_text, content, cancellable=True)
    except NotAPdf as error:
        raise UnreadableReceipt("not_a_pdf") from error
    except (TooManyPages, TimeoutError) as error:
        raise UnreadableReceipt("receipt_too_large") from error
    if not text.strip():
        raise UnreadableReceipt("scanned_receipt")
    try:
        receipt = parse_receipt(text)
    except NotAReceipt as error:
        raise UnreadableReceipt("unsupported_receipt") from error
    if len({line.text for line in receipt.lines}) > MAX_LINES:
        raise UnreadableReceipt("receipt_too_large")
    return receipt


async def match_lines(
    db: AsyncSession, household_id: UUID, lines: list[ReceiptLine]
) -> list[ReceiptItem]:
    """Each line with the food it most likely is."""
    texts = list(dict.fromkeys(line.text for line in lines))
    rows = await db.execute(
        select(ReceiptAlias.text, ReceiptAlias.food_id, ReceiptAlias.variant).where(
            ReceiptAlias.household_id == household_id,
            ReceiptAlias.text.in_(texts),
        )
    )
    aliases = {text: (food_id, variant) for text, food_id, variant in rows}
    found = {
        text: await search_foods(db, household_id, text, SUGGESTIONS)
        for text in texts
        if text not in aliases
    }
    # The variety a line names, such as "Erdbeere" for "ALMIGHURT ERD.", for a suggested
    # line and for a known line whose link remembers none.
    guesses = await guess_variants(
        db,
        {text: ids[0] for text, ids in found.items() if ids}
        | {
            text: food_id
            for text, (food_id, variant) in aliases.items()
            if food_id is not None and variant is None
        },
    )
    matches: dict[str, Resolution | NotFood] = {}
    for text, (food_id, variant) in aliases.items():
        matches[text] = (
            NotFood()
            if food_id is None
            else Known(food_id, variant, guessed_variant=guesses.get(text))
        )
    for text, ids in found.items():
        matches[text] = (
            Suggested(food_ids=ids, product=None, guessed_variant=guesses.get(text))
            if ids
            else Unknown(product=None)
        )
    return [
        ReceiptItem(text=line.text, units=line.units, match=matches[line.text]) for line in lines
    ]


class ReceiptsController(Controller):
    path = "/receipts"

    @post("", status_code=200, request_max_body_size=MAX_BYTES)
    async def read(
        self,
        household_id: FromPath[UUID],
        data: Annotated[ReceiptUpload, Body(media_type=RequestEncodingType.MULTI_PART)],
        db_session: NamedDependency[AsyncSession],
    ) -> list[ReceiptItem]:
        """The receipt's items, each with the food it most likely is. Stores nothing. A body over
        2 MB answers 413 before it is read, and so does a PDF with more pages or distinct
        lines than a receipt, or one that takes too long to read."""
        try:
            receipt = await read_receipt(await data.file.read())
        except UnreadableReceipt as error:
            raise ClientException(error.reason, status_code=STATUS[error.reason]) from error
        return await match_lines(db_session, household_id, receipt.lines)

    @get("/waiting")
    async def waiting(
        self, household_id: FromPath[UUID], db_session: NamedDependency[AsyncSession]
    ) -> list[WaitingReceiptSummary]:
        """The receipts that arrived by email and wait for review, newest first."""
        rows = await db_session.execute(
            select(
                WaitingReceipt.id,
                WaitingReceipt.store,
                WaitingReceipt.received_at,
                func.jsonb_array_length(WaitingReceipt.lines),
            )
            .where(WaitingReceipt.household_id == household_id)
            .order_by(WaitingReceipt.received_at.desc(), WaitingReceipt.id)
        )
        return [WaitingReceiptSummary(*row) for row in rows]

    @get("/waiting/{receipt_id:uuid}")
    async def open_waiting(
        self,
        household_id: FromPath[UUID],
        receipt_id: FromPath[UUID],
        db_session: NamedDependency[AsyncSession],
    ) -> list[ReceiptItem]:
        """The waiting receipt's items like `POST /receipts`, matched now, so links made since
        it arrived count."""
        lines = await db_session.scalar(
            select(WaitingReceipt.lines).where(
                WaitingReceipt.id == receipt_id, WaitingReceipt.household_id == household_id
            )
        )
        if lines is None:
            raise NotFoundException()
        return await match_lines(
            db_session, household_id, msgspec.convert(lines, list[ReceiptLine])
        )

    @delete("/waiting/{receipt_id:uuid}", status_code=204)
    async def throw_away(
        self,
        household_id: FromPath[UUID],
        receipt_id: FromPath[UUID],
        db_session: NamedDependency[AsyncSession],
    ) -> None:
        """Gone for everyone. A receipt that is already gone answers the same."""
        await db_session.execute(
            sql_delete(WaitingReceipt).where(
                WaitingReceipt.id == receipt_id, WaitingReceipt.household_id == household_id
            )
        )
