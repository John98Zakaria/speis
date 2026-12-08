import logging

from advanced_alchemy.extensions.litestar._utils import delete_aa_scope_state, get_aa_scope_state
from advanced_alchemy.extensions.litestar.plugins.init.config.common import (
    SESSION_TERMINUS_ASGI_EVENTS,
)
from litestar.constants import HTTP_RESPONSE_BODY, HTTP_RESPONSE_START
from litestar.types import BeforeMessageSendHookHandler, Message, Scope
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

FAILED = b'{"status_code":500,"detail":"Internal Server Error"}'
# False once the start answers 500, True once the error body went out.
_FAILED_KEY = "speis_commit_failed"


def commit_or_fail(session_scope_key: str) -> BeforeMessageSendHookHandler:
    """Commit a 2xx or 3xx response's session before it goes out, and answer 500 when that fails.

    advanced_alchemy's own autocommit logs a failed commit at debug level and still sends the
    success, so a client never learns its write was lost and the mail worker never retries.
    """

    async def handler(message: Message, scope: Scope) -> None:
        session: AsyncSession | None = get_aa_scope_state(scope, session_scope_key)
        try:
            if session is not None and message["type"] == HTTP_RESPONSE_START:
                if 200 <= message["status"] < 400:
                    try:
                        await session.commit()
                    except Exception:
                        logger.exception("Commit failed for %s", scope["path"])
                        await session.rollback()
                        _fail(message, scope)
                else:
                    await session.rollback()
            elif message["type"] == HTTP_RESPONSE_BODY and _FAILED_KEY in scope:
                message["body"] = b"" if scope[_FAILED_KEY] else FAILED  # type: ignore[typeddict-item]
                scope[_FAILED_KEY] = True  # type: ignore[typeddict-unknown-key]
        finally:
            if session is not None and message["type"] in SESSION_TERMINUS_ASGI_EVENTS:
                await session.close()
                delete_aa_scope_state(scope, session_scope_key)

    return handler


def _fail(message: Message, scope: Scope) -> None:
    message["status"] = 500  # type: ignore[typeddict-item]
    message["headers"] = [  # type: ignore[typeddict-item]
        *(
            (name, value)
            for name, value in message.get("headers", [])
            if name.lower() not in (b"content-length", b"content-type", b"location")
        ),
        (b"content-type", b"application/json"),
        (b"content-length", str(len(FAILED)).encode()),
    ]
    scope[_FAILED_KEY] = False  # type: ignore[typeddict-unknown-key]
