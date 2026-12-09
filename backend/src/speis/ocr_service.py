"""The OCR service: reads receipt photos for the app processes that set `OCR_URL` to it, so
they hold no OCR memory and a machine reads one photo at a time, whatever its process count.
It needs no settings and no database. Run it with
`litestar --app speis.ocr_service:create_app run`, and give it no public domain."""

from typing import Annotated

from litestar import Litestar, get, post
from litestar.enums import RequestEncodingType
from litestar.params import Body

from speis.receipts.routes import MAX_PHOTO_BYTES, PhotoText, PhotoUpload, read_photo


@post("/ocr", status_code=200, request_max_body_size=MAX_PHOTO_BYTES)
async def ocr(
    data: Annotated[PhotoUpload, Body(media_type=RequestEncodingType.MULTI_PART)],
) -> PhotoText:
    """The text of a photo of a receipt, or of the screenshots of one, in order."""
    return PhotoText(await read_photo([await file.read() for file in data.file]))


@get("/api/health")
async def health() -> str:
    """The Docker health check of the shared image asks this path."""
    return "ok"


def create_app() -> Litestar:
    return Litestar([ocr, health])
