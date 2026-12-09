"""With OCR_URL set, the app reads receipt photos through the OCR service and holds no OCR
itself. The service answers as the app would read the photo on its own."""

import json
from pathlib import Path

import httpx
import msgspec
import pytest
import respx
from litestar.testing import AsyncTestClient

from speis.config import Settings
from speis.ocr_service import create_app as create_ocr_app
from tests.conftest import MakeUser
from tests.stock_helpers import Home

OCR_URL = "http://ocr.internal"
CORPUS = Path(__file__).parent / "receipts" / "corpus"


@pytest.fixture(scope="session")
def settings(settings: Settings) -> Settings:
    return msgspec.structs.replace(settings, ocr_url=OCR_URL)


@pytest.fixture
async def anna(make_user: MakeUser) -> Home:
    return await Home.of(await make_user("Anna"))


@pytest.mark.ocr
async def test_the_app_reads_screenshots_through_the_ocr_service_in_order(
    anna: Home, respx_mock: respx.Router
) -> None:
    async with AsyncTestClient(app=create_ocr_app()) as service:

        async def forward(request: httpx.Request) -> httpx.Response:
            response = await service.post(
                "/ocr",
                content=request.content,
                headers={"content-type": request.headers["content-type"]},
            )
            return httpx.Response(response.status_code, content=response.content)

        respx_mock.post(f"{OCR_URL}/ocr").mock(side_effect=forward)
        receipt = CORPUS / "edeka-b"

        response = await anna.read_receipt_photo(
            *(image.read_bytes() for image in sorted(receipt.glob("*.jpg")))
        )

    assert response.status_code == 200, response.text
    assert [(item["text"], item["units"]) for item in response.json()["items"]] == [
        (row["text"], row["units"])
        for row in json.loads((receipt / "expected.json").read_text())["rows"]
    ]


@pytest.mark.parametrize(
    ("reply", "status", "detail"),
    [
        (
            httpx.Response(422, json={"status_code": 422, "detail": "not_an_image"}),
            422,
            "not_an_image",
        ),
        (
            httpx.Response(413, json={"status_code": 413, "detail": "receipt_too_large"}),
            413,
            "receipt_too_large",
        ),
        (httpx.Response(500, text="Internal Server Error"), 503, "ocr_unavailable"),
        (httpx.Response(200, text="<html>"), 503, "ocr_unavailable"),
        (httpx.ConnectError("refused"), 503, "ocr_unavailable"),
    ],
    ids=["not-an-image", "too-large", "failed", "garbage", "down"],
)
async def test_the_app_answers_as_the_ocr_service_does_or_that_it_is_down(
    anna: Home,
    respx_mock: respx.Router,
    reply: httpx.Response | Exception,
    status: int,
    detail: str,
) -> None:
    respx_mock.post(f"{OCR_URL}/ocr").mock(side_effect=[reply])

    response = await anna.read_receipt_photo(b"photo")

    assert response.status_code == status
    assert response.json()["detail"] == detail


@pytest.mark.parametrize(
    ("images", "status", "detail"),
    [([b"%PDF-1.4 not a photo"], 422, "not_an_image"), ([b"x"] * 9, 413, "receipt_too_large")],
    ids=["pdf", "too-many"],
)
async def test_the_ocr_service_answers_an_unreadable_upload_as_the_app_would(
    images: list[bytes], status: int, detail: str
) -> None:
    async with AsyncTestClient(app=create_ocr_app()) as service:
        response = await service.post(
            "/ocr", files=[("file", ("bon.jpg", image, "image/jpeg")) for image in images]
        )

    assert response.status_code == status
    assert response.json()["detail"] == detail
