"""The words of a push. The phone shows them without running Speis, so the server writes them,
in the recipient's language."""

from speis.domain import Locale
from speis.notifications.digest import Digest, Expiring, Unsure

TEXTS: dict[Locale, dict[str, str]] = {
    "en": {
        "expiring.title": "Eat soon",
        "expiring.alone": "{first} expires by tomorrow.",
        "expiring.more_one": "{first} and 1 more expire by tomorrow.",
        "expiring.more_other": "{first} and {more} more expire by tomorrow.",
        "unsure.title": "Fridge check",
        "unsure.body_one": "1 item nobody has seen in 3 weeks. Quick check?",
        "unsure.body_other": "{count} items nobody has seen in 3 weeks. Quick check?",
    },
    "de": {
        "expiring.title": "Bald essen",
        "expiring.alone": "{first} läuft bis morgen ab.",
        "expiring.more_one": "{first} und noch 1 Sache laufen bis morgen ab.",
        "expiring.more_other": "{first} und noch {more} Sachen laufen bis morgen ab.",
        "unsure.title": "Kühlschrank-Check",
        "unsure.body_one": "1 Sache hat seit 3 Wochen niemand gesehen. Kurz nachschauen?",
        "unsure.body_other": "{count} Sachen hat seit 3 Wochen niemand gesehen. Kurz nachschauen?",
    },
}


def _plural(count: int) -> str:
    return "one" if count == 1 else "other"


def render(message: Digest, locale: Locale) -> tuple[str, str]:
    """The title and body of a push."""
    texts = TEXTS[locale]
    match message:
        case Expiring(count=1, first=first):
            return texts["expiring.title"], texts["expiring.alone"].format(first=first)
        case Expiring(count=count, first=first):
            more = count - 1
            body = texts[f"expiring.more_{_plural(more)}"].format(first=first, more=more)
            return texts["expiring.title"], body
        case Unsure(count=count):
            body = texts[f"unsure.body_{_plural(count)}"].format(count=count)
            return texts["unsure.title"], body
