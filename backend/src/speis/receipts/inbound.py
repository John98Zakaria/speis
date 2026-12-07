from uuid import UUID

from litestar import Controller, get, post
from litestar.di import NamedDependency
from litestar.exceptions import NotFoundException
from litestar.params import FromPath
from msgspec import Struct
from sqlalchemy.ext.asyncio import AsyncSession

from speis.config import Settings
from speis.db.models import Household
from speis.receipts.mail import new_address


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
