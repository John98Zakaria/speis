"""aldi link names: a link made before links kept their printed name is named by its variety,
and an Aldi key names its store

Revision ID: 8c4f2b6e1d07
Revises: 5d1e7a3c9b62
Create Date: 2026-12-21 09:00:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "8c4f2b6e1d07"
down_revision: str | Sequence[str] | None = "5d1e7a3c9b62"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# An Aldi line's key is its article number, `ALDI 317329`, and the links made before
# 5d1e7a3c9b62 got the key as their name. Their variety started as the printed name on the
# receipt, so it is the best name there is. Only the Aldi parser makes such keys.
ALDI_KEY = r"text ~ '^ALDI \d+$'"


def upgrade() -> None:
    op.execute(
        f"update receipt_aliases set name = variant"
        f" where name = text and variant is not null and {ALDI_KEY}"
    )
    op.execute(f"update receipt_aliases set store = 'aldi' where store is null and {ALDI_KEY}")


def downgrade() -> None:
    """The names and stores filled in stay: they are right under the older revision too."""
