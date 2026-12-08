from collections.abc import Mapping
from typing import Annotated
from urllib.parse import urlsplit

import msgspec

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
    # Receipts by email is on when both are set.
    email_ingest_secret: Annotated[str, msgspec.Meta(min_length=32)] | None = None
    email_ingest_mail_domain: (
        Annotated[str, msgspec.Meta(pattern=r"^[a-z0-9.-]+\.[a-z]+$")] | None
    ) = None

    def __post_init__(self) -> None:
        if self.dev_login and urlsplit(self.public_url).hostname not in LOCAL_HOSTS:
            raise ValueError("DEV_LOGIN is only allowed when PUBLIC_URL points at localhost")
        if (self.email_ingest_secret is None) != (self.email_ingest_mail_domain is None):
            raise ValueError("Set EMAIL_INGEST_SECRET and EMAIL_INGEST_MAIL_DOMAIN together")


LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1"})


def load_settings(env: Mapping[str, str]) -> Settings:
    try:
        return msgspec.convert(dict(env), Settings, strict=False)
    except msgspec.ValidationError as error:
        raise ConfigError(f"Invalid environment: {error}") from error
