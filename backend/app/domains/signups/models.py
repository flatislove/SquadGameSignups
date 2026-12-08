from datetime import date, datetime, time
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Integer,
    Numeric,
    String,
    Text,
    Time,
    text,
)
from sqlalchemy.dialects.postgresql import ENUM as PG_ENUM
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base
from backend.app.domains.venues.models import Venue as VenueReadModel


def _utc_now_expr():
    return text("timezone('utc'::text, now())")


signup_status_enum = PG_ENUM(
    "confirmed",
    "reserve",
    "cancelled",
    name="signup_status",
    schema="public",
    create_type=False,
)

payment_status_enum = PG_ENUM(
    "unpaid",
    "pending",
    "approved",
    "rejected",
    name="payment_status",
    schema="public",
    create_type=False,
)

game_status_enum = PG_ENUM(
    "draft",
    "scheduled",
    "open",
    "live",
    "closed",
    "cancelled",
    name="game_status",
    schema="public",
    create_type=False,
)

community_role_enum = PG_ENUM(
    "owner",
    "admin",
    "moderator",
    "member",
    name="community_role",
    schema="public",
    create_type=False,
)


class GameSignupModel(Base):
    __tablename__ = "game_signups"
    __table_args__ = {"extend_existing": True}

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    game_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    community_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    player_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    signup_status: Mapped[str] = mapped_column(
        signup_status_enum,
        nullable=False,
        default="confirmed",
        server_default="confirmed",
    )
    payment_status: Mapped[str] = mapped_column(
        payment_status_enum,
        nullable=False,
        default="unpaid",
        server_default="unpaid",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
        server_onupdate=_utc_now_expr(),
    )


class GameReadModel(Base):
    __tablename__ = "games"
    __table_args__ = {"extend_existing": True}

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    community_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    venue_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    game_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    entry_fee: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    player_limit: Mapped[int] = mapped_column(Integer, nullable=False)
    organizer_name: Mapped[str] = mapped_column(Text, nullable=False)
    payment_details: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        game_status_enum,
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
    )


class PlayerReadModel(Base):
    __tablename__ = "players"
    __table_args__ = {"extend_existing": True}

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    community_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    user_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    telegram_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    telegram_username: Mapped[str | None] = mapped_column(Text, nullable=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(
        community_role_enum,
        nullable=False,
        default="member",
        server_default="member",
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
        server_onupdate=_utc_now_expr(),
    )


class CommunityReadModel(Base):
    __tablename__ = "communities"
    __table_args__ = {"extend_existing": True}

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    chat_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False)


class UserReadModel(Base):
    __tablename__ = "users"
    __table_args__ = {"extend_existing": True}

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    username: Mapped[str | None] = mapped_column(String, nullable=True)
    first_name: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
        server_onupdate=_utc_now_expr(),
    )


__all__ = [
    "CommunityReadModel",
    "GameReadModel",
    "GameSignupModel",
    "PlayerReadModel",
    "UserReadModel",
    "VenueReadModel",
]