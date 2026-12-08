"""Sending pushes to the phones people signed up."""

import logging
from collections.abc import Callable, Mapping
from datetime import datetime
from functools import partial
from typing import Literal, Protocol
from uuid import UUID

import anyio.to_thread
import msgspec
from msgspec import Struct
from py_vapid import Vapid02
from pywebpush import WebPushException, webpush
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from speis.db.models import PushSubscription

logger = logging.getLogger(__name__)

# A push the phone could not get within this many seconds is not worth showing any more.
TTL_SECONDS = 12 * 3600
GONE = frozenset({404, 410})

Sessions = Callable[[], AsyncSession]


class Push(Struct, frozen=True):
    """What the service worker shows. `tag` replaces an older push with the same tag."""

    title: str
    body: str
    url: str
    tag: str


PushResult = Literal["sent", "gone", "failed"]


class PushSender(Protocol):
    """Delivers one push to one phone. "gone" means the push service no longer knows it."""

    async def __call__(self, subscription: PushSubscription, push: Push) -> PushResult: ...


class WebPush:
    """The real sender, through the browser vendor's push service."""

    def __init__(self, private_key: str, subject: str) -> None:
        self.vapid = Vapid02.from_string(private_key)
        # Strict VAPID wants an https or mailto subject, and PUBLIC_URL is http on localhost.
        self.vapid.conf = {"no-strict": True}
        self.subject = subject

    async def __call__(self, subscription: PushSubscription, push: Push) -> PushResult:
        send = partial(
            webpush,
            subscription_info={
                "endpoint": subscription.endpoint,
                "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
            },
            data=msgspec.json.encode(push).decode(),
            vapid_private_key=self.vapid,
            vapid_claims={"sub": self.subject},
            ttl=TTL_SECONDS,
            timeout=10,
        )
        try:
            await anyio.to_thread.run_sync(send)
        except WebPushException as error:
            if error.status_code in GONE:
                return "gone"
            logger.warning("Push to %s failed: %s", subscription.endpoint, error)
            return "failed"
        except Exception:
            logger.exception("Push to %s failed", subscription.endpoint)
            return "failed"
        return "sent"


async def push_to_users(
    sessionmaker: Sessions,
    pushes: Mapping[UUID, Push],
    sender: PushSender,
) -> None:
    """Sends each user's push to every phone they signed up. A phone the push service no longer
    knows is deleted, and a failed send is dropped."""
    async with sessionmaker() as db:
        subscriptions = list(
            await db.scalars(select(PushSubscription).where(PushSubscription.user_id.in_(pushes)))
        )
    results = {s.id: await sender(s, pushes[s.user_id]) for s in subscriptions}
    gone = [id for id, result in results.items() if result == "gone"]
    sent = [id for id, result in results.items() if result == "sent"]
    async with sessionmaker() as db, db.begin():
        if gone:
            await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(gone)))
        if sent:
            await db.execute(
                update(PushSubscription)
                .where(PushSubscription.id.in_(sent))
                .values(last_sent_at=datetime.now().astimezone())
            )
