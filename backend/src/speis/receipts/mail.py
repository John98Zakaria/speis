"""Receipt mail: household addresses and what a mail carries. Pure: no database, no network."""

import html
import re
import secrets
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import parseaddr

from speis.households.invites import ALPHABET

ADDRESS_PREFIX = "bon-"
# 60 bits: no one finds an address by guessing, and it still fits on one line of a phone.
ADDRESS_LENGTH = 12


def new_address() -> str:
    """The local part of a household's receipt address, such as `bon-k7m2xq4hd9wc`."""
    return ADDRESS_PREFIX + "".join(secrets.choice(ALPHABET.lower()) for _ in range(ADDRESS_LENGTH))


# An address as Speis finds it in a mail and takes it from a member.
ADDRESS_PATTERN = r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"
_ADDRESS = re.compile(ADDRESS_PATTERN)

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
    passing DMARC, or DKIM signed by its domain, and the envelope sender with a passing SPF.
    Cloudflare checks the HELO name too, as `spf=… smtp.helo=…`; only the result for
    `smtp.mailfrom` speaks for the envelope."""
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
        method == "spf" and result == "pass" and props.get("smtp.mailfrom") == envelope
        for method, result, props in results
    ):
        senders.add(forwarding_mailbox(envelope))
    return senders


# The tags a mail service puts after `+` in the envelope sender when a mailbox forwards a mail
# automatically: Gmail's `anna+caf_=bon-…=bon.speis.example@gmail.com`, and Microsoft's Sender
# Rewriting Scheme `anna+SRS=44ldt=IX=rewe.de=ebon@outlook.com` (Outlook.com, Hotmail, and
# Microsoft 365). The service sends with this envelope only for the mailbox before the `+`.
FORWARDING_TAGS = ("caf_=", "srs=")


def forwarding_mailbox(envelope: str) -> str:
    """`anna@gmail.com` for an automatic forward from that mailbox, the envelope as it is
    otherwise."""
    local, _, domain = envelope.rpartition("@")
    mailbox, plus, tag = local.partition("+")
    return f"{mailbox}@{domain}" if plus and tag.startswith(FORWARDING_TAGS) else envelope


@dataclass(frozen=True)
class ForwardingService:
    """A mail service that asks the receipt address to confirm before a member's mailbox
    forwards to it. Outlook.com and Hotmail forward without asking."""

    name: str
    # The confirmation's header From, which Cloudflare must vouch for.
    sender: re.Pattern[str]
    link: re.Pattern[str]
    # The code that the service's settings page takes instead of the link.
    code: re.Pattern[str] | None = None


FORWARDING_SERVICES = (
    ForwardingService(
        "gmail",
        sender=re.compile(r"forwarding-noreply@google\.com"),
        link=re.compile(r"https://mail(?:-settings)?\.google\.com/mail/[^\s<>\"']*vf-[^\s<>\"']+"),
        code=re.compile(r"\(#(\d{6,})\)"),
    ),
    ForwardingService(
        "yahoo",
        # Yahoo's own senders only: any address of yahoo-inc.com, and no-reply on yahoo.com.
        sender=re.compile(
            r"[^@\s]+@(?:[a-z0-9-]+\.)*yahoo-inc\.com|no-?reply@(?:[a-z0-9-]+\.)*yahoo\.com"
        ),
        link=re.compile(
            r"https://(?:[a-z0-9-]+\.)*yahoo\.com/[^\s<>\"']*(?:verif|confirm)[^\s<>\"']*",
            re.IGNORECASE,
        ),
    ),
)


@dataclass(frozen=True)
class ForwardingConfirmation:
    service: str
    requester: str
    link: str
    code: str | None


def forwarding_confirmation(
    message: EmailMessage, senders: set[str], members: set[str]
) -> ForwardingConfirmation | None:
    """The link that lets a member's mailbox forward to the receipt address, from a mail
    service's confirmation that Cloudflare vouches for and that names the member's address."""
    subject = str(message.get("Subject", ""))
    text = f"{subject}\n{_text(message)}"
    named = {address.lower() for address in _ADDRESS.findall(text)}
    for service in FORWARDING_SERVICES:
        if not any(service.sender.fullmatch(sender) for sender in senders):
            continue
        link = service.link.search(text)
        requester = min(named & members, default=None)
        if link is None or requester is None:
            return None
        code = service.code.search(subject) if service.code else None
        return ForwardingConfirmation(
            service.name, requester, link.group(0), code.group(1) if code else None
        )
    return None


def _text(message: EmailMessage) -> str:
    """The plain text of the mail, or its HTML when it has no plain text, entities decoded."""
    body = message.get_body(preferencelist=("plain", "html"))
    content = body.get_content() if body is not None else ""
    return html.unescape(content) if isinstance(content, str) else ""


def _unquoted(value: str) -> str:
    """A property value without its quotes. Cloudflare quotes `smtp.mailfrom` when the address
    holds a `=`, as Gmail's forwarding envelope `anna+caf_=bon-…=bon.speis.example@gmail.com`
    does."""
    return value[1:-1] if len(value) >= 2 and value[0] == value[-1] == '"' else value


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
        props = {
            key: _unquoted(value)
            for key, _, value in (token.partition("=") for token in statement[1:])
        }
        results.append((method, result, props))
    return results
