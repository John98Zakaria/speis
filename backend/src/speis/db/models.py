from datetime import datetime
from typing import ClassVar
from uuid import UUID, uuid4

from sqlalchemy import (
    ARRAY,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from speis.domain import Category, DateKind, Locale, LocationKind, Role


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_label)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )
    type_annotation_map: ClassVar = {datetime: DateTime(timezone=True), str: Text()}


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("locale in ('de', 'en')", name="locale"),
        ForeignKeyConstraint(
            ["id", "main_household_id"],
            ["memberships.user_id", "memberships.household_id"],
            name="fk_users_main_household_memberships",
            deferrable=True,
            initially="DEFERRED",
            use_alter=True,
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    google_sub: Mapped[str] = mapped_column(unique=True)
    email: Mapped[str]
    display_name: Mapped[str]
    avatar_url: Mapped[str | None]
    locale: Mapped[Locale] = mapped_column(Text())
    main_household_id: Mapped[UUID]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class UserSession(Base):
    __tablename__ = "sessions"

    token_hash: Mapped[bytes] = mapped_column(LargeBinary(), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime]
    last_seen_at: Mapped[datetime]
    expires_at: Mapped[datetime]


class Household(Base):
    __tablename__ = "households"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str]
    timezone: Mapped[str] = mapped_column(server_default="Europe/Berlin")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (CheckConstraint("role in ('owner', 'member')", name="role"),)

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    household_id: Mapped[UUID] = mapped_column(
        ForeignKey("households.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[Role] = mapped_column(Text())
    notify_expiry: Mapped[bool]
    joined_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Invite(Base):
    __tablename__ = "invites"

    code_hash: Mapped[bytes] = mapped_column(LargeBinary(), primary_key=True)
    household_id: Mapped[UUID] = mapped_column(ForeignKey("households.id", ondelete="CASCADE"))
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    used_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class Location(Base):
    __tablename__ = "locations"
    __table_args__ = (
        CheckConstraint("kind in ('fridge', 'freezer', 'pantry', 'other')", name="kind"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    household_id: Mapped[UUID] = mapped_column(
        ForeignKey("households.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str]
    kind: Mapped[LocationKind] = mapped_column(Text())
    sort_order: Mapped[int]


class Food(Base):
    __tablename__ = "foods"
    __table_args__ = (
        CheckConstraint("(key is null) = (household_id is not null)", name="built_in_xor_custom"),
        CheckConstraint("date_kind in ('use_by', 'best_before')", name="date_kind"),
        CheckConstraint(
            "location_kind in ('fridge', 'freezer', 'pantry', 'other')", name="location_kind"
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    key: Mapped[str | None] = mapped_column(unique=True)
    household_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("households.id", ondelete="CASCADE"), index=True
    )
    name_de: Mapped[str]
    name_en: Mapped[str]
    short_de: Mapped[str]
    short_en: Mapped[str]
    aliases: Mapped[list[str]] = mapped_column(ARRAY(Text()), server_default="{}")
    category: Mapped[Category] = mapped_column(Text())
    location_kind: Mapped[LocationKind] = mapped_column(Text())
    shelf_life_days: Mapped[dict[str, int]] = mapped_column(JSONB(), server_default="{}")
    opened_days: Mapped[int | None]
    date_kind: Mapped[DateKind] = mapped_column(Text())
    off_categories: Mapped[list[str]] = mapped_column(ARRAY(Text()), server_default="{}")


class FoodTerm(Base):
    __tablename__ = "food_terms"
    __table_args__ = (
        Index(
            "ix_food_terms_term_trgm",
            "term",
            postgresql_using="gin",
            postgresql_ops={"term": "gin_trgm_ops"},
        ),
    )

    food_id: Mapped[UUID] = mapped_column(
        ForeignKey("foods.id", ondelete="CASCADE"), primary_key=True
    )
    household_id: Mapped[UUID | None] = mapped_column(index=True)
    term: Mapped[str] = mapped_column(primary_key=True)


class FoodHabit(Base):
    __tablename__ = "food_habits"

    household_id: Mapped[UUID] = mapped_column(
        ForeignKey("households.id", ondelete="CASCADE"), primary_key=True
    )
    food_id: Mapped[UUID] = mapped_column(
        ForeignKey("foods.id", ondelete="CASCADE"), primary_key=True
    )
    default_location_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("locations.id", ondelete="SET NULL")
    )
    recent_shelf_lives: Mapped[dict[str, list[int]]] = mapped_column(JSONB(), server_default="{}")
    add_count: Mapped[int] = mapped_column(Integer(), server_default="0")
    last_added_at: Mapped[datetime | None]
    staple: Mapped[bool] = mapped_column(server_default="true")
