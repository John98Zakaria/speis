from collections.abc import Mapping
from typing import Annotated
from urllib.parse import urlsplit

import msgspec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from py_vapid import Vapid02, b64urlencode

from speis.logs import LogFormat


class ConfigError(Exception):
    pass


class Settings(msgspec.Struct, frozen=True, kw_only=True, rename="upper"):
    database_url: Annotated[str, msgspec.Meta(pattern=r"^postgresql\+asyncpg://")]
    public_url: Annotated[str, msgspec.Meta(pattern=r"^https?://[^/]+$")]
    google_client_id: Annotated[str, msgspec.Meta(min_length=1)]
    google_client_secret: Annotated[str, msgspec.Meta(min_length=1)]
    cookie_secret: Annotated[bytes, msgspec.Meta(min_length=32)]
    dev_login: bool = False
    # JSON for the log drain, text for a person reading a terminal.
    log_format: LogFormat = "json"
    off_url: Annotated[str, msgspec.Meta(pattern=r"^https?://[^/]+$")] = (
        "https://world.openfoodfacts.org"
    )
    # The OCR service that reads receipt photos (`speis.ocr_service`). Unset, each process reads
    # photos itself.
    ocr_url: Annotated[str, msgspec.Meta(pattern=r"^https?://[^/]+$")] | None = None
    # Receipts by email is on when both are set.
    email_ingest_secret: Annotated[str, msgspec.Meta(min_length=32)] | None = None
    email_ingest_mail_domain: (
        Annotated[str, msgspec.Meta(pattern=r"^[a-z0-9.-]+\.[a-z]+$")] | None
    ) = None
    # Push is on when both are set. The public key is the browser's `applicationServerKey`,
    # the private key is the base64 of the key in raw or DER form.
    vapid_public_key: Annotated[str, msgspec.Meta(pattern=r"^[A-Za-z0-9_-]{87}$")] | None = None
    vapid_private_key: Annotated[str, msgspec.Meta(min_length=1)] | None = None

    def __post_init__(self) -> None:
        if self.dev_login and urlsplit(self.public_url).hostname not in LOCAL_HOSTS:
            raise ValueError("DEV_LOGIN is only allowed when PUBLIC_URL points at localhost")
        if (self.email_ingest_secret is None) != (self.email_ingest_mail_domain is None):
            raise ValueError("Set EMAIL_INGEST_SECRET and EMAIL_INGEST_MAIL_DOMAIN together")
        if (self.vapid_public_key is None) != (self.vapid_private_key is None):
            raise ValueError("Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY together")
        key = self.vapid_private_key
        if key is not None and public_key_of(key) != self.vapid_public_key:
            raise ValueError("VAPID_PUBLIC_KEY does not belong to VAPID_PRIVATE_KEY")

    @property
    def push_on(self) -> bool:
        return self.vapid_private_key is not None


def public_key_of(private_key: str) -> str | None:
    """The `applicationServerKey` that belongs to a VAPID private key, or None for a key that
    does not parse."""
    try:
        key = Vapid02.from_string(private_key).private_key.public_key()
    except Exception:
        return None
    return b64urlencode(key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint))


LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1"})


def load_settings(env: Mapping[str, str]) -> Settings:
    try:
        return msgspec.convert(dict(env), Settings, strict=False)
    except msgspec.ValidationError as error:
        raise ConfigError(f"Invalid environment: {error}") from error
