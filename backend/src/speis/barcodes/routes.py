from typing import Any
from uuid import UUID

from litestar import Controller, Request, get
from litestar.datastructures import State
from litestar.di import NamedDependency
from litestar.exceptions import ClientException
from litestar.params import FromPath
from msgspec import Struct
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from speis.barcodes.off import fetch_product
from speis.barcodes.rules import OffFood, is_valid_barcode, match_categories
from speis.config import Settings
from speis.db.models import BarcodeAlias, Food, User
from speis.foods.catalog import load_catalog
from speis.foods.flavors import guess_variant


class Alias(Struct):
    barcode: str
    food_id: UUID
    variant: str | None
    pack_size: int | None


class Product(Struct):
    """What Open Food Facts calls the package, shown as a hint and never stored."""

    name: str | None
    quantity: str | None


class Known(Struct, tag="known", omit_defaults=True):
    food_id: UUID
    variant: str | None
    pack_size: int | None = None
    """The pieces in this package, remembered for a food counted by the piece."""
    guessed_variant: str | None = None
    """The variety a receipt line names when its link remembers none."""


class Suggested(Struct, tag="suggested", omit_defaults=True):
    food_ids: list[UUID]
    product: Product | None
    guessed_variant: str | None = None
    """The variety the product name or receipt line names for the first food, such as
    "Erdbeere" for "ALMIGHURT ERD."."""


class Unknown(Struct, tag="unknown"):
    product: Product | None


Resolution = Known | Suggested | Unknown


class BarcodesController(Controller):
    path = "/barcodes"

    @get("")
    async def aliases(
        self, household_id: FromPath[UUID], db_session: NamedDependency[AsyncSession]
    ) -> list[Alias]:
        rows = await db_session.execute(
            select(
                BarcodeAlias.barcode,
                BarcodeAlias.food_id,
                BarcodeAlias.variant,
                BarcodeAlias.pack_size,
            )
            .where(BarcodeAlias.household_id == household_id)
            .order_by(BarcodeAlias.barcode)
        )
        return [Alias(*row) for row in rows]

    @get("/{code:str}/resolve")
    async def resolve(
        self,
        household_id: FromPath[UUID],
        code: FromPath[str],
        request: Request[User, Any, State],
        settings: NamedDependency[Settings],
        db_session: NamedDependency[AsyncSession],
    ) -> Resolution:
        if not is_valid_barcode(code):
            raise ClientException("invalid_barcode", status_code=422)
        known = (
            await db_session.execute(
                select(BarcodeAlias.food_id, BarcodeAlias.variant, BarcodeAlias.pack_size).where(
                    BarcodeAlias.household_id == household_id, BarcodeAlias.barcode == code
                )
            )
        ).one_or_none()
        if known is not None:
            return Known(*known)
        off = await fetch_product(code, settings.public_url, settings.off_url)
        if off is None:
            return Unknown(product=None)
        product = Product(name=off.name(request.user.locale), quantity=off.quantity or None)
        foods = (
            await db_session.execute(
                select(
                    Food.id,
                    Food.off_categories,
                    Food.off_name_words,
                    Food.off_not_categories,
                    Food.off_fallback_words,
                    Food.name_de,
                    Food.name_en,
                    Food.variants,
                )
                .where(Food.visible_to(household_id))
                .order_by(Food.key)
            )
        ).all()
        name = product.name or ""
        matches = match_categories(off.categories_tags, name, [OffFood(*row[:5]) for row in foods])
        if not matches:
            return Unknown(product=product)
        *_, name_de, name_en, variants = next(row for row in foods if row[0] == matches[0])
        guessed = guess_variant(name, [name_de, name_en], variants, load_catalog().flavors)
        return Suggested(food_ids=matches, product=product, guessed_variant=guessed)
