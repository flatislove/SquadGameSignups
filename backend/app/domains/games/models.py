from __future__ import annotations

import enum
import uuid
from datetime import date, datetime, time
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Text,
    Time,
    UniqueConstraint,
    text,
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


NOT_STARTED_GAME_STATUSES: frozenset[str] = frozenset({
    GameStatus.DRAFT.value,
    GameStatus.SCHEDULED.value,
    GameStatus.OPEN.value,
})

CAN_SIGNUP_GAME_STATUSES: frozenset[str] = frozenset({
    GameStatus.OPEN.value,
})


def is_not_started_game_status(status_value: str | GameStatus | None) -> bool:
    raw = status_value.value if isinstance(status_value, GameStatus) else str(status_value or "")
    return raw.strip().lower() in NOT_STARTED_GAME_STATUSES


def can_signup_for_game_status(status_value: str | GameStatus | None) -> bool:
    raw = status_value.value if isinstance(status_value, GameStatus) else str(status_value or "")
    return raw.strip().lower() in CAN_SIGNUP_GAME_STATUSES


class SignupStatus(str, enum.Enum):
    CONFIRMED = "confirmed"
    RESERVE = "reserve"
    SUGGESTED = "suggested"
    CANCELLED = "cancelled"


class PaymentStatus(str, enum.Enum):
    UNPAID = "unpaid"
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    REFUND_PENDING = "refund_pending"
    REFUNDED = "refunded"


class RefundResolutionType(str, enum.Enum):
    PENDING = "pending"
    DEPOSIT = "deposit"
    CASH = "cash"


game_status_enum = PG_ENUM(
    GameStatus.DRAFT.value,
    GameStatus.SCHEDULED.value,
    GameStatus.OPEN.value,
    GameStatus.LIVE.value,
    GameStatus.CLOSED.value,
    GameStatus.CANCELLED.value,
    name="game_status",
    schema="public",
    create_type=False,
)

signup_status_enum = PG_ENUM(
    SignupStatus.CONFIRMED.value,
    SignupStatus.RESERVE.value,
    SignupStatus.SUGGESTED.value,
    SignupStatus.CANCELLED.value,
    name="signup_status",
    schema="public",
    create_type=False,
)

payment_status_enum = PG_ENUM(
    PaymentStatus.UNPAID.value,
    PaymentStatus.PENDING.value,
    PaymentStatus.APPROVED.value,
    PaymentStatus.REJECTED.value,
    PaymentStatus.REFUND_PENDING.value,
    PaymentStatus.REFUNDED.value,
    name="payment_status",
    schema="public",
    create_type=False,
)

refund_resolution_enum = PG_ENUM(
    RefundResolutionType.PENDING.value,
    RefundResolutionType.DEPOSIT.value,
    RefundResolutionType.CASH.value,
    name="refund_resolution_type",
    schema="public",
    create_type=False,
)


def _utc_now_expr():
    return text("timezone('utc'::text, now())")


class CommunityGamePreset(Base):
    __tablename__ = "community_game_presets"
    __table_args__ = {"extend_existing": True}

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    community_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("communities.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )


class Game(Base):
    __tablename__ = "games"
    __table_args__ = (
        UniqueConstraint("id", "community_id", name="uq_games_id_community"),
        CheckConstraint("end_time > start_time", name="chk_games_time_range"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    community_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("communities.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    preset_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("community_game_presets.id", ondelete="SET NULL"),
        nullable=True,
    )
    venue_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("venues.id", ondelete="SET NULL"),
        nullable=True,
    )
    title: Mapped[str] = mapped_column(Text, default="", server_default=text("''"), nullable=False)
    game_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time] = mapped_column(Time(timezone=False), nullable=False)
    end_time: Mapped[time] = mapped_column(Time(timezone=False), nullable=False)
    status: Mapped[str] = mapped_column(
        game_status_enum,
        default=GameStatus.OPEN.value,
        server_default=text("'open'"),
        nullable=False,
    )
    publish_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    payment_reminders: Mapped[list[Any]] = mapped_column(
        JSONB,
        default=list,
        server_default=text("'[]'::jsonb"),
        nullable=False,
    )
    is_editing_closed: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=text("false"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=_utc_now_expr(),
        nullable=False,
    )
    finished_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    closed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    closed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    @property
    def is_closed_or_cancelled(self) -> bool:
        return str(self.status).strip().lower() in {
            GameStatus.CLOSED.value,
            GameStatus.CANCELLED.value,
        }

    @property
    def can_edit_details(self) -> bool:
        return not bool(self.is_editing_closed) and not self.is_closed_or_cancelled


class GameSignup(Base):
    __tablename__ = "game_signups"
    __table_args__ = (
        UniqueConstraint("id", "game_id", name="uq_game_signups_id_game"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    game_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("games.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    player_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("players.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    suggested_by_player_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("players.id", ondelete="SET NULL"),
        nullable=True,
    )
    signup_status: Mapped[str] = mapped_column(
        signup_status_enum,
        default=SignupStatus.CONFIRMED.value,
        server_default=text("'confirmed'"),
        nullable=False,
    )
    payment_status: Mapped[str] = mapped_column(
        payment_status_enum,
        default=PaymentStatus.UNPAID.value,
        server_default=text("'unpaid'"),
        nullable=False,
    )
    paid_via_deposit: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=text("false"),
        nullable=False,
    )
    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    late_cancel: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=text("false"),
        nullable=False,
    )
    refund_resolution: Mapped[str] = mapped_column(
        refund_resolution_enum,
        default=RefundResolutionType.PENDING.value,
        server_default=text("'pending'"),
        nullable=False,
    )
    refund_resolved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    refund_resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=_utc_now_expr(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=_utc_now_expr(),
        onupdate=_utc_now_expr(),
        nullable=False,
    )
