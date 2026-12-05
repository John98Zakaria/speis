from importlib.metadata import version

import httpx
import msgspec

from speis.domain import Locale

PRODUCT_PATH = "/api/v2/product/{code}"
TIMEOUT_SECONDS = 3.0
FIELDS = "product_name,product_name_de,product_name_en,quantity,categories_tags"


class OffProduct(msgspec.Struct, frozen=True):
    product_name: str | None = None
    product_name_de: str | None = None
    product_name_en: str | None = None
    quantity: str | None = None
    categories_tags: list[str] = msgspec.field(default_factory=list)

    def name(self, locale: Locale) -> str | None:
        localized = self.product_name_de if locale == "de" else self.product_name_en
        return (localized or self.product_name or "").strip() or None


class _Response(msgspec.Struct):
    status: int = 0
    product: OffProduct | None = None


def user_agent(public_url: str) -> str:
    return f"Speis/{version('speis')} ({public_url})"


async def fetch_product(code: str, public_url: str, off_url: str) -> OffProduct | None:
    """The product for a barcode, or None when Open Food Facts does not know it, is slow, or
    fails. The caller shows a hint and stores nothing."""
    try:
        async with httpx.AsyncClient(
            timeout=TIMEOUT_SECONDS, headers={"user-agent": user_agent(public_url)}
        ) as http:
            response = await http.get(
                off_url + PRODUCT_PATH.format(code=code), params={"fields": FIELDS}
            )
        if response.status_code != 200:
            return None
        body = msgspec.json.decode(response.content, type=_Response)
    except (httpx.HTTPError, msgspec.DecodeError, msgspec.ValidationError):
        return None
    return body.product if body.status == 1 else None
