from collections.abc import Mapping
from typing import Annotated

import msgspec


class ConfigError(Exception):
    pass


class Settings(msgspec.Struct, frozen=True, kw_only=True, rename="upper"):
    database_url: Annotated[str, msgspec.Meta(pattern=r"^postgresql\+asyncpg://")]
    public_url: Annotated[str, msgspec.Meta(pattern=r"^https?://[^/]+$")]
    google_client_id: Annotated[str, msgspec.Meta(min_length=1)]
    google_client_secret: Annotated[str, msgspec.Meta(min_length=1)]
    cookie_secret: Annotated[bytes, msgspec.Meta(min_length=32)]


def load_settings(env: Mapping[str, str]) -> Settings:
    try:
        return msgspec.convert(dict(env), Settings)
    except msgspec.ValidationError as error:
        raise ConfigError(f"Invalid environment: {error}") from error
