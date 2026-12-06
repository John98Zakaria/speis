from dataclasses import dataclass
from io import BytesIO
from typing import Annotated
from uuid import UUID

import anyio
from litestar import Controller, post
from litestar.datastructures import UploadFile
from litestar.di import NamedDependency
from litestar.enums import RequestEncodingType
from litestar.exceptions import ClientException
from litestar.params import Body, FromPath
from msgspec import Struct
from pypdf import PdfReader
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from speis.barcodes.routes import Known, Resolution, Suggested, Unknown
from speis.barcodes.rules import SUGGESTIONS
from speis.db.models import ReceiptAlias
from speis.foods.terms import guess_variants, search_foods
from speis.receipts.lines import NotAReceipt
from speis.receipts.stores import parse_receipt

MAX_BYTES = 2 * 1024 * 1024


@dataclass
class ReceiptUpload:
    file: UploadFile


class NotFood(Struct, tag="not_food"):
    """The household marked this line as not food."""


class ReceiptItem(Struct):
    text: str
    units: int
    match: Resolution | NotFood


async def _guess_variants(db: AsyncSession, matches: dict[str, Resolution | NotFood]) -> None:
    """Fills in the variety a line names, such as "Erdbeere" for "ALMIGHURT ERD.", on a suggested
    line and on a known line whose link remembers none."""
    open_lines = [
        (text, match)
        for text, match in matches.items()
        if isinstance(match, Suggested) or (isinstance(match, Known) and match.variant is None)
    ]
    named = [
        (text, match.food_ids[0] if isinstance(match, Suggested) else match.food_id)
        for text, match in open_lines
    ]
    for (_, match), variant in zip(open_lines, await guess_variants(db, named), strict=True):
        match.variant = variant


def pdf_text(content: bytes) -> str:
    """The text of every page. pypdf raises many kinds of errors on a damaged file, not only
    its own, so any error here means the upload is not a PDF we can read."""
    if not content.startswith(b"%PDF-"):
        raise ClientException("not_a_pdf", status_code=422)
    try:
        return "\n".join(page.extract_text() for page in PdfReader(BytesIO(content)).pages)
    except Exception as error:
        raise ClientException("not_a_pdf", status_code=422) from error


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
        2 MB answers 413 before it is read."""
        content = await data.file.read()
        text = await anyio.to_thread.run_sync(pdf_text, content)
        if not text.strip():
            raise ClientException("scanned_receipt", status_code=422)
        try:
            lines = parse_receipt(text)
        except NotAReceipt as error:
            raise ClientException("unsupported_receipt", status_code=422) from error
        rows = await db_session.execute(
            select(ReceiptAlias.text, ReceiptAlias.food_id, ReceiptAlias.variant).where(
                ReceiptAlias.household_id == household_id,
                ReceiptAlias.text.in_([line.text for line in lines]),
            )
        )
        aliases = {text: (food_id, variant) for text, food_id, variant in rows}
        matches: dict[str, Resolution | NotFood] = {}
        for text in dict.fromkeys(line.text for line in lines):
            if text in aliases:
                food_id, variant = aliases[text]
                matches[text] = NotFood() if food_id is None else Known(food_id, variant)
            elif found := await search_foods(db_session, household_id, text, SUGGESTIONS):
                matches[text] = Suggested(food_ids=found, product=None)
            else:
                matches[text] = Unknown(product=None)
        await _guess_variants(db_session, matches)
        return [
            ReceiptItem(text=line.text, units=line.units, match=matches[line.text])
            for line in lines
        ]
