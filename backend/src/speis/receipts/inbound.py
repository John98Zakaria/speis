import email
import email.policy
import hmac
import logging
from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from datetime import timedelta
from typing import Annotated
from uuid import UUID

import anyio
import msgspec
from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig
from litestar import Controller, Litestar, Request, get, post
from litestar.di import NamedDependency
from litestar.exceptions import ClientException, NotAuthorizedException, NotFoundException
from litestar.params import FromPath, HeaderParameter
from msgspec import Struct
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from speis.auth.origin import SKIP_ORIGIN_CHECK
from speis.config import Settings
from speis.db.models import Household, Membership, User, WaitingReceipt
from speis.receipts.mail import new_address, receipt_pdfs, recipient_local_part, verified_senders
from speis.receipts.routes import MAX_BYTES, read_receipt

# The mail worker rejects bigger mail before it gets here.
MAX_MAIL_BYTES = 5 * 1024 * 1024
KEEP_WAITING = timedelta(days=14)
CLEANUP_SECONDS = 60 * 60

logger = logging.getLogger(__name__)


class ReceiptAddress(Struct):
    address: str


def _receipt_address(settings: Settings, local_part: str) -> ReceiptAddress:
    if settings.email_ingest_mail_domain is None:
        raise NotFoundException()
    return ReceiptAddress(f"{local_part}@{settings.email_ingest_mail_domain}")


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
        """Made on first view. Only then is the row locked, so two first views make one."""
        household = await db_session.get_one(Household, household_id)
        if household.receipt_address is None:
            await db_session.refresh(household, with_for_update=True)
        if household.receipt_address is None:
            household.receipt_address = new_address()
        return _receipt_address(settings, household.receipt_address)

    @post("", status_code=200)
    async def replace(
        self,
        household_id: FromPath[UUID],
        settings: NamedDependency[Settings],
        db_session: NamedDependency[AsyncSession],
    ) -> ReceiptAddress:
        """A new address. Mail to the old one is dropped from now on."""
        household = await db_session.get_one(Household, household_id)
        household.receipt_address = address = new_address()
        return _receipt_address(settings, address)


@post(
    "/inbound/receipts",
    status_code=204,
    request_max_body_size=MAX_MAIL_BYTES,
    include_in_schema=False,
    opt={SKIP_ORIGIN_CHECK: True},
)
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
    expected = f"Bearer {settings.email_ingest_secret}".encode()
    given = request.headers.get("authorization", "").encode()
    if settings.email_ingest_secret is None or not hmac.compare_digest(expected, given):
        raise NotAuthorizedException()
    local_part = recipient_local_part(recipient, settings.email_ingest_mail_domain or "")
    if local_part is None:
        return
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
        except ClientException:
            continue
        if not receipt.lines:
            continue
        db_session.add(
            WaitingReceipt(
                household_id=household_id,
                store=receipt.store,
                lines=msgspec.to_builtins(receipt.lines),
                missing=msgspec.to_builtins(receipt.missing),
            )
        )


async def forget_old_receipts(db: AsyncSession) -> None:
    """Receipts nobody reviewed in KEEP_WAITING go away."""
    await db.execute(
        delete(WaitingReceipt).where(WaitingReceipt.received_at < func.now() - KEEP_WAITING)
    )


def forget_old_receipts_hourly(
    alchemy: SQLAlchemyAsyncConfig,
) -> Callable[[Litestar], AbstractAsyncContextManager[None]]:
    """Runs forget_old_receipts at start and every hour while the app runs. Every worker runs
    it, which is harmless, and a failed run waits for the next."""

    async def run() -> None:
        while True:
            try:
                async with alchemy.get_session() as db, db.begin():
                    await forget_old_receipts(db)
            except Exception:
                logger.exception("Forgetting old waiting receipts failed")
            await anyio.sleep(CLEANUP_SECONDS)

    @asynccontextmanager
    async def lifespan(_: Litestar) -> AsyncIterator[None]:
        async with anyio.create_task_group() as tasks:
            tasks.start_soon(run)
            yield
            tasks.cancel_scope.cancel()

    return lifespan
