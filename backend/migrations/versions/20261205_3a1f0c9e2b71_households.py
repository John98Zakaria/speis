"""households, memberships, invites and locations

Revision ID: 3a1f0c9e2b71
Revises: c7f87d2d2ddf
Create Date: 2026-12-05 13:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "3a1f0c9e2b71"
down_revision: str | Sequence[str] | None = "c7f87d2d2ddf"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BACKFILL = """
do $$
declare
  u record;
  new_household uuid;
begin
  for u in select id, display_name, locale from users loop
    new_household := gen_random_uuid();
    insert into households (id, name) values (
      new_household,
      case when u.locale = 'en'
        then split_part(u.display_name, ' ', 1) || '''s household'
        else 'Haushalt von ' || split_part(u.display_name, ' ', 1)
      end
    );
    insert into memberships (user_id, household_id, role, notify_expiry)
      values (u.id, new_household, 'owner', true);
    insert into locations (id, household_id, name, kind, sort_order)
      select gen_random_uuid(), new_household,
        case when u.locale = 'en' then d.en else d.de end, d.kind, d.sort_order
      from (values
        ('fridge', 0, 'Kühlschrank', 'Fridge'),
        ('freezer', 1, 'Gefrierfach', 'Freezer'),
        ('pantry', 2, 'Vorratskammer', 'Pantry')
      ) as d (kind, sort_order, de, en);
    update users set main_household_id = new_household where id = u.id;
  end loop;
end
$$;
"""


def upgrade() -> None:
    op.create_table(
        "households",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("timezone", sa.Text(), server_default="Europe/Berlin", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_households")),
    )
    op.create_table(
        "memberships",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("household_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("notify_expiry", sa.Boolean(), nullable=False),
        sa.Column(
            "joined_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint("role in ('owner', 'member')", name=op.f("ck_memberships_role")),
        sa.ForeignKeyConstraint(
            ["household_id"],
            ["households.id"],
            name=op.f("fk_memberships_household_id_households"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_memberships_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("user_id", "household_id", name=op.f("pk_memberships")),
    )
    op.create_index(
        op.f("ix_memberships_household_id"), "memberships", ["household_id"], unique=False
    )
    op.create_table(
        "invites",
        sa.Column("code_hash", sa.LargeBinary(), nullable=False),
        sa.Column("household_id", sa.Uuid(), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("used_by", sa.Uuid(), nullable=True),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name=op.f("fk_invites_created_by_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["household_id"],
            ["households.id"],
            name=op.f("fk_invites_household_id_households"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["used_by"], ["users.id"], name=op.f("fk_invites_used_by_users"), ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("code_hash", name=op.f("pk_invites")),
    )
    op.create_table(
        "locations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("household_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "kind in ('fridge', 'freezer', 'pantry', 'other')", name=op.f("ck_locations_kind")
        ),
        sa.ForeignKeyConstraint(
            ["household_id"],
            ["households.id"],
            name=op.f("fk_locations_household_id_households"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_locations")),
    )
    op.create_index(op.f("ix_locations_household_id"), "locations", ["household_id"], unique=False)
    op.add_column("users", sa.Column("main_household_id", sa.Uuid(), nullable=True))
    op.execute(BACKFILL)
    op.alter_column("users", "main_household_id", nullable=False)
    op.create_foreign_key(
        "fk_users_main_household_memberships",
        "users",
        "memberships",
        ["id", "main_household_id"],
        ["user_id", "household_id"],
        deferrable=True,
        initially="DEFERRED",
    )


def downgrade() -> None:
    op.drop_constraint("fk_users_main_household_memberships", "users", type_="foreignkey")
    op.drop_column("users", "main_household_id")
    op.drop_index(op.f("ix_locations_household_id"), table_name="locations")
    op.drop_table("locations")
    op.drop_table("invites")
    op.drop_index(op.f("ix_memberships_household_id"), table_name="memberships")
    op.drop_table("memberships")
    op.drop_table("households")
