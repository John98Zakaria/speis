import re
from email.message import EmailMessage
from pathlib import Path
from typing import Any

import pytest
from httpx import Response
from litestar.testing import AsyncTestClient

from tests.conftest import INBOUND_SECRET, MakeUser
from tests.stock_helpers import Home, kaufland_pdf, receipt_pdf, text_pdf


@pytest.fixture
async def anna(make_user: MakeUser) -> Home:
    return await Home.of(await make_user("Anna"))


async def receipt_address(home: Home) -> str:
    response = await home.client.get(f"/api/households/{home.id}/receipt-address")
    assert response.status_code == 200
    return response.json()["address"]


async def test_a_household_gets_one_receipt_address_on_first_view(
    anna: Home, make_user: MakeUser
) -> None:
    ben = await Home.of(await make_user("Ben"))

    address = await receipt_address(anna)

    assert re.fullmatch(r"bon-[0-9a-hjkmnp-tv-z]{12}@bon\.speis\.test", address)
    assert await receipt_address(anna) == address
    assert await receipt_address(ben) != address


async def test_a_new_receipt_address_replaces_the_old_one(anna: Home) -> None:
    old = await receipt_address(anna)

    response = await anna.client.post(f"/api/households/{anna.id}/receipt-address")

    assert response.status_code == 200
    assert response.json()["address"] != old
    assert await receipt_address(anna) == response.json()["address"]


ITEMS = (Path(__file__).parent / "fixtures" / "rewe-items.txt").read_text().splitlines()
REWE_EBON = text_pdf("REWE Markt GmbH", *ITEMS)
PASSED = (
    "mx.cloudflare.net; dkim=pass header.d=example.com header.s=s1"
    " (signature verified); dmarc=pass header.from=example.com; spf=none"
)


def receipt_mail(
    *pdfs: tuple[str, bytes],
    sender: str = "Anna <anna@example.com>",
    authentication: list[str] | None = None,
    others: list[tuple[str, str, bytes]] | None = None,
) -> bytes:
    """A mail with these PDF attachments, as Cloudflare hands it to the mail worker: its
    Authentication-Results field first."""
    message = EmailMessage()
    for field in [PASSED] if authentication is None else authentication:
        message["Authentication-Results"] = field
    message["From"] = sender
    message["To"] = "someone@bon.speis.test"
    message["Subject"] = "Dein REWE eBon"
    message.set_content("Danke für deinen Einkauf.")
    for name, content in pdfs:
        message.add_attachment(content, maintype="application", subtype="pdf", filename=name)
    for maintype, subtype, content in others or []:
        message.add_attachment(content, maintype=maintype, subtype=subtype, filename="logo")
    return message.as_bytes()


async def deliver(
    client: AsyncTestClient,
    raw: bytes,
    to: str,
    envelope_from: str = "bounce@mail.example.net",
    secret: str = INBOUND_SECRET,
) -> Response:
    return await client.post(
        "/api/inbound/receipts",
        content=raw,
        headers={
            "authorization": f"Bearer {secret}",
            "x-speis-to": to,
            "x-speis-from": envelope_from,
        },
    )


async def waiting(home: Home) -> list[dict[str, Any]]:
    response = await home.client.get(f"/api/households/{home.id}/receipts/waiting")
    assert response.status_code == 200
    return response.json()


async def test_a_forwarded_ebon_waits_for_review(anna: Home, client: AsyncTestClient) -> None:
    address = await receipt_address(anna)

    response = await deliver(client, receipt_mail(("eBon.pdf", REWE_EBON)), address)

    assert response.status_code == 204
    [receipt] = await waiting(anna)
    assert (receipt["store"], receipt["lines"]) == ("rewe", 18)


async def test_a_kaufland_receipt_sent_as_any_file_ending_in_pdf_waits_too(
    anna: Home, client: AsyncTestClient
) -> None:
    message = EmailMessage()
    message["Authentication-Results"] = PASSED
    message["From"] = "anna@example.com"
    message.add_attachment(
        kaufland_pdf("Milch  1,19 B"),
        maintype="application",
        subtype="octet-stream",
        filename="Kassenbon.PDF",
    )

    await deliver(client, message.as_bytes(), await receipt_address(anna))

    assert [(r["store"], r["lines"]) for r in await waiting(anna)] == [("kaufland", 1)]


async def test_a_mail_without_the_secret_is_refused(anna: Home, client: AsyncTestClient) -> None:
    address = await receipt_address(anna)
    raw = receipt_mail(("eBon.pdf", REWE_EBON))

    wrong = await deliver(client, raw, address, secret="x" * 33)
    missing = await client.post(
        "/api/inbound/receipts", content=raw, headers={"x-speis-to": address, "x-speis-from": ""}
    )

    assert (wrong.status_code, missing.status_code) == (401, 401)
    assert await waiting(anna) == []


async def test_mail_to_an_unknown_or_replaced_address_is_dropped(
    anna: Home, client: AsyncTestClient
) -> None:
    old = await receipt_address(anna)
    await anna.client.post(f"/api/households/{anna.id}/receipt-address")
    local_part = (await receipt_address(anna)).split("@")[0]
    raw = receipt_mail(("eBon.pdf", REWE_EBON))

    answers = [
        (await deliver(client, raw, to)).status_code
        for to in [old, "bon-0000000000000@bon.speis.test", f"{local_part}@elsewhere.test"]
    ]

    assert answers == [204, 204, 204]
    assert await waiting(anna) == []


async def test_an_address_matches_in_any_case(anna: Home, client: AsyncTestClient) -> None:
    address = await receipt_address(anna)

    await deliver(
        client, receipt_mail(("eBon.pdf", REWE_EBON), sender="ANNA@Example.COM"), address.upper()
    )

    assert len(await waiting(anna)) == 1


async def test_mail_from_someone_outside_the_household_is_dropped(
    anna: Home, client: AsyncTestClient, make_user: MakeUser
) -> None:
    await make_user("Eve")
    eve = "mx.cloudflare.net; dkim=pass header.d=example.com; dmarc=pass header.from=example.com"

    response = await deliver(
        client,
        receipt_mail(("eBon.pdf", REWE_EBON), sender="eve@example.com", authentication=[eve]),
        await receipt_address(anna),
        envelope_from="eve@example.com",
    )

    assert response.status_code == 204
    assert await waiting(anna) == []


@pytest.mark.parametrize(
    "authentication",
    [
        [],
        ["mx.cloudflare.net; dkim=fail header.d=example.com; dmarc=fail header.from=example.com"],
        ["mx.cloudflare.net; dkim=pass header.d=mailer.example.net; dmarc=none"],
        ["mx.cloudflare.net; spf=pass smtp.mailfrom=anna@example.com"],
        ["mx.example.net; dkim=pass header.d=example.com; dmarc=pass header.from=example.com"],
        ["mx.cloudflare.net; dmarc=fail header.from=example.com", PASSED],
    ],
    ids=["none", "failed", "other-domain", "spf-is-not-the-header", "not-cloudflare", "forged"],
)
async def test_a_members_address_that_cloudflare_did_not_verify_is_dropped(
    anna: Home, client: AsyncTestClient, authentication: list[str]
) -> None:
    raw = receipt_mail(("eBon.pdf", REWE_EBON), authentication=authentication)

    response = await deliver(client, raw, await receipt_address(anna))

    assert response.status_code == 204
    assert await waiting(anna) == []


async def test_a_member_as_the_envelope_sender_needs_a_passing_spf(
    anna: Home, client: AsyncTestClient
) -> None:
    address = await receipt_address(anna)
    for result in ["fail", "pass"]:
        authentication = f"mx.cloudflare.net; spf={result} smtp.mailfrom=anna@example.com"
        raw = receipt_mail(
            ("eBon.pdf", REWE_EBON), sender="ebon@rewe.example", authentication=[authentication]
        )

        await deliver(client, raw, address, envelope_from="Anna@example.com")

    assert len(await waiting(anna)) == 1


async def test_only_readable_pdfs_wait_and_at_most_three(
    anna: Home, client: AsyncTestClient
) -> None:
    address = await receipt_address(anna)
    unreadable = receipt_mail(
        ("broken.pdf", b"%PDF-1.4 broken"),
        ("scan.pdf", text_pdf()),
        ("lidl.pdf", text_pdf("LIDL", "Milch 1,19 A")),
        others=[("image", "png", b"\x89PNG"), ("text", "plain", b"EUR\nMILCH 1,19 B")],
    )
    four = receipt_mail(*[(f"{n}.pdf", receipt_pdf(f"MILCH{n}  1,19 B")) for n in range(4)])

    await deliver(client, unreadable, address)
    assert await waiting(anna) == []
    await deliver(client, four, address)

    assert len(await waiting(anna)) == 3
