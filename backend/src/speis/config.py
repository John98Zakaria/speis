from collections.abc import Mapping
from typing import Annotated
from urllib.parse import urlsplit

import msgspec


class ConfigError(Exception):
    pass


class Settings(msgspec.Struct, frozen=True, kw_only=True, rename="upper"):
    database_url: Annotated[str, msgspec.Meta(pattern=r"^postgresql\+asyncpg://")]
    public_url: Annotated[str, msgspec.Meta(pattern=r"^https?://[^/]+$")]
    google_client_id: Annotated[str, msgspec.Meta(min_length=1)]
    google_client_secret: Annotated[str, msgspec.Meta(min_length=1)]
    cookie_secret: Annotated[bytes, msgspec.Meta(min_length=32)]
    dev_login: bool = False
    off_url: Annotated[str, msgspec.Meta(pattern=r"^https?://[^/]+$")] = (
        "https://world.openfoodfacts.org"
    )

    def __post_init__(self) -> None:
        if self.dev_login and urlsplit(self.public_url).hostname not in LOCAL_HOSTS:
            raise ValueError("DEV_LOGIN is only allowed when PUBLIC_URL points at localhost")


LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1"})


def load_settings(env: Mapping[str, str]) -> Settings:
    try:
        return msgspec.convert(dict(env), Settings, strict=False)
    except msgspec.ValidationError as error:
        raise ConfigError(f"Invalid environment: {error}") from error
