import email
import email.policy
import hmac
from typing import Annotated
from uuid import UUID

import msgspec
from litestar import Controller, Request, get, post
from litestar.di import NamedDependency
from litestar.exceptions import NotAuthorizedException, NotFoundException
from litestar.params import FromPath, HeaderParameter
from msgspec import Struct
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from speis.config import Settings
from speis.db.models import Household, Membership, User, WaitingReceipt
from speis.receipts.mail import new_address, receipt_pdfs, recipient_local_part, verified_senders
from speis.receipts.routes import MAX_BYTES, UnreadableReceipt, read_receipt

# The mail worker rejects bigger mail before it gets here.
MAX_MAIL_BYTES = 5 * 1024 * 1024


class ReceiptAddress(Struct):
    address: str


def _mail_domain(settings: Settings) -> str:
    if settings.receipt_mail_domain is None:
        raise NotFoundException()
    return settings.receipt_mail_domain


class ReceiptAddressController(Controller):
    """The address that receives the household's receipt mail. 404 while receipts by email is
    not configured."""

    path = "/receipt-address"

    @get("")
    async def show(
        self,
        household_id: FromPath[UUID],
        settings: NamedDependency[Settings],
        db_session: NamedDependency[AsyncSession],
    ) -> ReceiptAddress:
        """Made on first view."""
        domain = _mail_domain(settings)
        household = await db_session.get_one(Household, household_id, with_for_update=True)
        if household.receipt_address is None:
            household.receipt_address = new_address()
        return ReceiptAddress(f"{household.receipt_address}@{domain}")

    @post("", status_code=200)
    async def replace(
        self,
        household_id: FromPath[UUID],
        settings: NamedDependency[Settings],
        db_session: NamedDependency[AsyncSession],
    ) -> ReceiptAddress:
        """A new address. Mail to the old one is dropped from now on."""
        domain = _mail_domain(settings)
        household = await db_session.get_one(Household, household_id)
        household.receipt_address = new_address()
        return ReceiptAddress(f"{household.receipt_address}@{domain}")


@post("/inbound/receipts", status_code=204, request_max_body_size=MAX_MAIL_BYTES)
async def inbound_receipts(
    request: Request,
    recipient: Annotated[str, HeaderParameter(name="X-Speis-To")],
    envelope_from: Annotated[str, HeaderParameter(name="X-Speis-From")],
    settings: NamedDependency[Settings],
    db_session: NamedDependency[AsyncSession],
) -> None:
    """A raw mail from the Cloudflare Email Worker. Each PDF receipt it carries waits for review
    in the household that owns the recipient address, when a member sent it. Any other mail
    answers 204 too and stores nothing, so the answer tells nothing about addresses or members.
    Speis never replies to a mail."""
    expected = f"Bearer {settings.inbound_secret}".encode()
    given = request.headers.get("authorization", "").encode()
    if settings.inbound_secret is None or not hmac.compare_digest(expected, given):
        raise NotAuthorizedException()
    local_part = recipient_local_part(recipient, settings.receipt_mail_domain or "")
    household_id = await db_session.scalar(
        select(Household.id).where(Household.receipt_address == local_part)
    )
    if household_id is None:
        return
    message = email.message_from_bytes(await request.body(), policy=email.policy.default)
    members = await db_session.scalars(
        select(func.lower(User.email))
        .join(Membership, Membership.user_id == User.id)
        .where(Membership.household_id == household_id)
    )
    if verified_senders(message, envelope_from).isdisjoint(members):
        return
    for content in receipt_pdfs(message):
        if len(content) > MAX_BYTES:
            continue
        try:
            receipt = await read_receipt(content)
        except UnreadableReceipt:
            continue
        db_session.add(
            WaitingReceipt(
                household_id=household_id,
                store=receipt.store,
                lines=msgspec.to_builtins(receipt.lines),
            )
        )
