"""Receipt mail: household addresses and what a mail carries. Pure: no database, no network."""

import re
import secrets
from email.message import EmailMessage
from email.utils import parseaddr

from speis.households.invites import ALPHABET

ADDRESS_PREFIX = "bon-"
# 60 bits: no one finds an address by guessing, and it still fits on one line of a phone.
ADDRESS_LENGTH = 12


def new_address() -> str:
    """The local part of a household's receipt address, such as `bon-k7m2xq4hd9wc`."""
    return ADDRESS_PREFIX + "".join(secrets.choice(ALPHABET.lower()) for _ in range(ADDRESS_LENGTH))


MAX_ATTACHMENTS = 3
# Cloudflare Email Routing checks SPF, DKIM, and DMARC and prepends its results as the first
# Authentication-Results field. Later fields came with the mail and prove nothing.
AUTHSERV_ID = "mx.cloudflare.net"
_COMMENT = re.compile(r"\([^()]*\)")


def recipient_local_part(recipient: str, domain: str) -> str | None:
    """`bon-k7m2xq4hd9wc` for `Bon-K7M2XQ4HD9WC@bon.speis.example`, None for another domain."""
    local, at, recipient_domain = parseaddr(recipient)[1].lower().rpartition("@")
    return local if at and recipient_domain == domain else None


def receipt_pdfs(message: EmailMessage) -> list[bytes]:
    """The first MAX_ATTACHMENTS PDFs anywhere in the mail, forwarded mails included."""
    pdfs: list[bytes] = []
    for part in message.walk():
        is_pdf = part.get_content_type() == "application/pdf" or (
            part.get_filename() or ""
        ).lower().endswith(".pdf")
        content = part.get_payload(decode=True) if is_pdf and not part.is_multipart() else None
        if isinstance(content, bytes) and content:
            pdfs.append(content)
            if len(pdfs) == MAX_ATTACHMENTS:
                break
    return pdfs


def verified_senders(message: EmailMessage, envelope_from: str) -> set[str]:
    """The lower-case addresses Cloudflare vouches sent this mail: the header From with a
    passing DMARC, or DKIM signed by its domain, and the envelope sender with a passing SPF."""
    results = _cloudflare_results(message)
    senders: set[str] = set()
    header_from = parseaddr(str(message.get("From", "")))[1].lower()
    domain = header_from.rpartition("@")[2]
    if "@" in header_from and any(
        (method == "dmarc" and result == "pass" and props.get("header.from", domain) == domain)
        or (method == "dkim" and result == "pass" and props.get("header.d") == domain)
        for method, result, props in results
    ):
        senders.add(header_from)
    envelope = parseaddr(envelope_from)[1].lower()
    if "@" in envelope and any(
        method == "spf" and result == "pass" and props.get("smtp.mailfrom", envelope) == envelope
        for method, result, props in results
    ):
        senders.add(envelope)
    return senders


def _cloudflare_results(message: EmailMessage) -> list[tuple[str, str, dict[str, str]]]:
    """Each `method=result` of Cloudflare's Authentication-Results field (RFC 8601) with its
    lower-case properties, such as `("dkim", "pass", {"header.d": "example.com"})`."""
    fields = message.get_all("Authentication-Results") or []
    if not fields:
        return []
    text = str(fields[0])
    while _COMMENT.search(text):
        text = _COMMENT.sub(" ", text)
    authserv_id, *statements = (part.split() for part in text.lower().split(";"))
    if authserv_id[:1] != [AUTHSERV_ID]:
        return []
    results: list[tuple[str, str, dict[str, str]]] = []
    for statement in statements:
        if not statement or "=" not in statement[0]:
            continue
        method, _, result = statement[0].partition("=")
        props = {key: value for key, _, value in (token.partition("=") for token in statement[1:])}
        results.append((method, result, props))
    return results
