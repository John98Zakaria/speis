from io import BytesIO

from pypdf import PdfReader

# A REWE eBon or a Kaufland receipt is one to three pages.
MAX_PAGES = 10


class NotAPdf(Exception):
    """pypdf could not read the upload."""


class TooManyPages(Exception):
    """The PDF has more pages than a receipt."""


def pdf_text(content: bytes) -> str:
    """The text of every page. Runs in a worker process, so this module imports only pypdf.
    pypdf raises many kinds of errors on a damaged file, not only its own, so any error here
    means the upload is not a PDF we can read."""
    if not content.startswith(b"%PDF-"):
        raise NotAPdf
    try:
        pages = PdfReader(BytesIO(content)).pages
        if len(pages) > MAX_PAGES:
            raise TooManyPages
        return "\n".join(page.extract_text() for page in pages)
    except TooManyPages:
        raise
    except Exception as error:
        raise NotAPdf from error
