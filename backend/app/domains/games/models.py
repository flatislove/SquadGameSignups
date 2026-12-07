from __future__ import annotations

import enum
import uuid
from datetime import date, datetime, time
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    Numeric,
    Text,
    Time,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ENUM as PG_ENUM
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base


class GameStatus(str, enum.Enum):
    DRAFT = "draft"
    SCHEDULED = "scheduled"
    OPEN = "open"
    LIVE = "live"
    CLOSED = "closed"
    CANCELLED = "cancelled"


class SignupStatus(str, enum.Enum):
    CONFIRMED = "confirmed"
    RESERVE = "reserve"
    CANCELLED = "cancelled"


class PaymentStatus(str, enum.Enum):
    UNPAID = "unpaid"
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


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


class Game(Base):
    __tablename__ = "games"
    __table_args__ = (
        UniqueConstraint("id", "community_id", name="uq_games_id_community"),
        CheckConstraint("end_time > start_time", name="chk_games_time_range"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=func.gen_random_uuid(),
    )
    community_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("communities.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    venue_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("venues.id", ondelete="SET NULL"),
        nullable=True,
    )
    title: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    game_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time] = mapped_column(Time(timezone=False), nullable=False)
    end_time: Mapped[time] = mapped_column(Time(timezone=False), nullable=False)
    entry_fee: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        default=Decimal("0.00"),
        server_default="0.00",
        nullable=False,
    )
    player_limit: Mapped[int] = mapped_column(
        Integer,
        default=18,
        server_default="18",
        nullable=False,
    )
    organizer_name: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    payment_details: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    status: Mapped[str] = mapped_column(
        game_status_enum,
        default=GameStatus.OPEN.value,
        server_default=GameStatus.OPEN.value,
        nullable=False,
    )
    publish_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    payment_reminders: Mapped[list[Any]] = mapped_column(
        JSONB,
        default=list,
        server_default="[]",
        nullable=False,
    )
    announcement_message_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    is_editing_closed: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default="false",
        nullable=False,
    )
    rating_recalculated: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default="false",
        nullable=False,
    )
    rating_snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        default=dict,
        server_default="{}",
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    closed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )


class GameSignup(Base):
    __tablename__ = "game_signups"
    __table_args__ = (
        UniqueConstraint("id", "game_id", name="uq_game_signups_id_game"),
        ForeignKeyConstraint(
            ["game_id", "community_id"],
            ["games.id", "games.community_id"],
            name="fk_game_signups_game_community",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["player_id", "community_id"],
            ["players.id", "players.community_id"],
            name="fk_game_signups_player_community",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=func.gen_random_uuid(),
    )
    game_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        index=True,
        nullable=False,
    )
    community_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        index=True,
        nullable=False,
    )
    player_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        index=True,
        nullable=False,
    )
    signup_status: Mapped[str] = mapped_column(
        signup_status_enum,
        default=SignupStatus.CONFIRMED.value,
        server_default=SignupStatus.CONFIRMED.value,
        nullable=False,
    )
    payment_status: Mapped[str] = mapped_column(
        payment_status_enum,
        default=PaymentStatus.UNPAID.value,
        server_default=PaymentStatus.UNPAID.value,
        nullable=False,
    )
    receipt_link: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )