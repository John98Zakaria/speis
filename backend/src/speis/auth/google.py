from urllib.parse import urlencode

import httpx
import msgspec
from joserfc import jwt
from joserfc.errors import JoseError
from joserfc.jwk import KeySet, KeySetSerialization

from speis.auth.flow import OAuthFlow, code_challenge

AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ["https://accounts.google.com", "accounts.google.com"]


class SignInError(Exception):
    pass


class GoogleIdentity(msgspec.Struct, frozen=True):
    sub: str
    email: str
    name: str | None = None
    picture: str | None = None


class _TokenResponse(msgspec.Struct):
    id_token: str


def authorization_url(*, client_id: str, redirect_uri: str, flow: OAuthFlow) -> str:
    query = urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": flow.state,
            "nonce": flow.nonce,
            "code_challenge": code_challenge(flow.code_verifier),
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
    )
    return f"{AUTHORIZATION_ENDPOINT}?{query}"


def verify_id_token(
    id_token: str, jwks: KeySetSerialization, *, client_id: str, nonce: str, now: int
) -> GoogleIdentity:
    claims = jwt.JWTClaimsRegistry(
        now=now,
        leeway=60,
        iss={"essential": True, "values": ISSUERS},
        aud={"essential": True, "value": client_id},
        exp={"essential": True},
        sub={"essential": True},
        email={"essential": True},
        nonce={"essential": True, "value": nonce},
        email_verified={"essential": True, "value": True},
    )
    try:
        token = jwt.decode(id_token, KeySet.import_key_set(jwks), algorithms=["RS256"])
        claims.validate(token.claims)
        return msgspec.convert(token.claims, GoogleIdentity)
    except (JoseError, ValueError, msgspec.ValidationError) as error:
        raise SignInError("Google returned an invalid ID token") from error


async def identify(
    http: httpx.AsyncClient,
    *,
    code: str,
    flow: OAuthFlow,
    client_id: str,
    client_secret: str,
    redirect_uri: str,
    now: int,
) -> GoogleIdentity:
    """Exchange the authorization code and verify the ID token Google returns for it."""
    try:
        token_response = await http.post(
            TOKEN_ENDPOINT,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "code_verifier": flow.code_verifier,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": redirect_uri,
            },
        )
        token_response.raise_for_status()
        id_token = msgspec.json.decode(token_response.content, type=_TokenResponse).id_token
        jwks_response = await http.get(JWKS_URI)
        jwks_response.raise_for_status()
        jwks = jwks_response.json()
    except (httpx.HTTPError, msgspec.DecodeError, ValueError) as error:
        raise SignInError("Google token exchange failed") from error
    return verify_id_token(id_token, jwks, client_id=client_id, nonce=flow.nonce, now=now)
