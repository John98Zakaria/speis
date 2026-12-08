import pytest

from speis.config import ConfigError, load_settings

VALID_ENV = {
    "DATABASE_URL": "postgresql+asyncpg://speis:speis@db:5432/speis",
    "PUBLIC_URL": "https://speis.example",
    "GOOGLE_CLIENT_ID": "client-id",
    "GOOGLE_CLIENT_SECRET": "client-secret",
    "COOKIE_SECRET": "ZGV2LW9ubHktY29va2llLXNlY3JldC0zMi1ieXRlcyE=",
}


def test_parses_a_complete_environment() -> None:
    settings = load_settings(VALID_ENV)

    assert settings.public_url == "https://speis.example"
    assert settings.cookie_secret == b"dev-only-cookie-secret-32-bytes!"
    assert settings.off_url == "https://world.openfoodfacts.org"


def test_the_open_food_facts_server_can_be_replaced() -> None:
    settings = load_settings({**VALID_ENV, "OFF_URL": "http://localhost:9"})

    assert settings.off_url == "http://localhost:9"


@pytest.mark.parametrize("missing", sorted(VALID_ENV))
def test_rejects_a_missing_variable(missing: str) -> None:
    env = {name: value for name, value in VALID_ENV.items() if name != missing}

    with pytest.raises(ConfigError, match=missing):
        load_settings(env)


def test_dev_login_is_allowed_on_localhost() -> None:
    env = {**VALID_ENV, "PUBLIC_URL": "http://localhost:5173", "DEV_LOGIN": "true"}

    assert load_settings(env).dev_login


def test_dev_login_is_rejected_on_a_public_url() -> None:
    with pytest.raises(ConfigError, match="DEV_LOGIN"):
        load_settings({**VALID_ENV, "DEV_LOGIN": "true"})


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("PUBLIC_URL", "https://speis.example/"),
        ("DATABASE_URL", "postgresql://speis@db/speis"),
        ("COOKIE_SECRET", "c2hvcnQ="),
        ("OFF_URL", "world.openfoodfacts.org"),
    ],
)
def test_rejects_a_malformed_variable(name: str, value: str) -> None:
    with pytest.raises(ConfigError, match=name):
        load_settings({**VALID_ENV, name: value})


RECEIPT_MAIL = {"EMAIL_INGEST_SECRET": "x" * 44, "EMAIL_INGEST_MAIL_DOMAIN": "bon.speis.example"}


def test_receipts_by_email_is_off_unless_configured() -> None:
    settings = load_settings({**VALID_ENV, **RECEIPT_MAIL})

    assert settings.email_ingest_mail_domain == "bon.speis.example"
    assert load_settings(VALID_ENV).email_ingest_mail_domain is None


@pytest.mark.parametrize("name", sorted(RECEIPT_MAIL))
def test_receipts_by_email_needs_both_settings(name: str) -> None:
    with pytest.raises(ConfigError, match="EMAIL_INGEST_SECRET and EMAIL_INGEST_MAIL_DOMAIN"):
        load_settings({**VALID_ENV, name: RECEIPT_MAIL[name]})


def test_logs_are_json_unless_text_is_asked_for() -> None:
    assert load_settings(VALID_ENV).log_format == "json"
    assert load_settings({**VALID_ENV, "LOG_FORMAT": "text"}).log_format == "text"


def test_rejects_an_unknown_log_format() -> None:
    with pytest.raises(ConfigError, match="LOG_FORMAT"):
        load_settings({**VALID_ENV, "LOG_FORMAT": "xml"})


PUSH = {
    "VAPID_PUBLIC_KEY": (
        "BFjRzAdWVt5dQ7-rp1XZvCATQPaJ9vlP4dtIbuMyaaVXx4wyUR4hl9ZSrm5vSkE047zSPVWlvtUBGzYptEEko8U"
    ),
    "VAPID_PRIVATE_KEY": "DSPiyVvdSK_YK4AtmsomRE5WaYVM7oKILVf89acLPyE",
}
OTHER_PUBLIC_KEY = (
    "BMl7Y3qGl0SpxaqPt7pBdpwO07QkxFJeH6fQnB_tUM0r9fOAqxbjeOr1ajvzDiwFdybpCoMvC7CSzkQypM2WdKU"
)


def test_push_is_off_unless_configured() -> None:
    assert load_settings({**VALID_ENV, **PUSH}).push_on
    assert not load_settings(VALID_ENV).push_on


@pytest.mark.parametrize("name", sorted(PUSH))
def test_push_needs_both_keys(name: str) -> None:
    with pytest.raises(ConfigError, match="VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY"):
        load_settings({**VALID_ENV, name: PUSH[name]})


def test_push_rejects_a_public_key_of_another_private_key() -> None:
    with pytest.raises(ConfigError, match="does not belong"):
        load_settings({**VALID_ENV, **PUSH, "VAPID_PUBLIC_KEY": OTHER_PUBLIC_KEY})
