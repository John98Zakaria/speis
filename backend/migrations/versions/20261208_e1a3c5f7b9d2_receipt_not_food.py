"""receipt lines that are not food

Revision ID: e1a3c5f7b9d2
Revises: 6a3d1b8e5c24
Create Date: 2026-12-08 09:00:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "e1a3c5f7b9d2"
down_revision: str | Sequence[str] | None = "6a3d1b8e5c24"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("receipt_aliases", "food_id", nullable=True)


def downgrade() -> None:
    op.execute("delete from receipt_aliases where food_id is null")
    op.alter_column("receipt_aliases", "food_id", nullable=False)
