"""receipt lines that are not food

Revision ID: e1a3c5f7b9d2
Revises: b4d8e2f6a913
Create Date: 2026-12-05 19:00:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "e1a3c5f7b9d2"
down_revision: str | Sequence[str] | None = "b4d8e2f6a913"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("receipt_aliases", "food_id", nullable=True)


def downgrade() -> None:
    op.execute("delete from receipt_aliases where food_id is null")
    op.alter_column("receipt_aliases", "food_id", nullable=False)
