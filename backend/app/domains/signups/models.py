from __future__ import annotations

from datetime import date, datetime, time
from enum import StrEnum
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Text,
    Time,
    text,
)
from sqlalchemy.dialects.postgresql import ENUM as PG_ENUM
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base
from backend.app.domains.games.models import (
    GameStatus,
    PaymentStatus,
    RefundResolutionType,
    SignupStatus,
    game_status_enum,
    payment_status_enum,
    refund_resolution_enum,
    signup_status_enum,
)
from backend.app.domains.venues.models import Venue as VenueReadModel

NOT_STARTED_GAME_STATUSES: frozenset[str] = frozenset({
    GameStatus.DRAFT.value,
    GameStatus.SCHEDULED.value,
    GameStatus.OPEN.value,
})

NON_SIGNUP_GAME_STATUSES: frozenset[str] = frozenset({
    GameStatus.LIVE.value,
    GameStatus.CLOSED.value,
    GameStatus.CANCELLED.value,
})


class SignupKind(StrEnum):
    MEMBER = "member"
    GUEST_PLUS_ONE = "guest_plus_one"
    INVITED = "invited"


SIGNUP_KINDS: frozenset[str] = frozenset({
    SignupKind.MEMBER.value,
    SignupKind.GUEST_PLUS_ONE.value,
    SignupKind.INVITED.value,
})


def _utc_now_expr():
    return text("timezone('utc'::text, now())")


community_role_enum = PG_ENUM(
    "creator",
    "administrator",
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
    player_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    suggested_by_player_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        nullable=True,
    )
    signup_kind: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default=SignupKind.MEMBER.value,
        server_default=text("'member'"),
    )
    signup_status: Mapped[str] = mapped_column(
        signup_status_enum,
        nullable=False,
        default=SignupStatus.CONFIRMED.value,
        server_default=text("'confirmed'"),
    )
    payment_status: Mapped[str] = mapped_column(
        payment_status_enum,
        nullable=False,
        default=PaymentStatus.UNPAID.value,
        server_default=text("'unpaid'"),
    )
    paid_via_deposit: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    is_voluntary_reserve: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    skip_next_promotion: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    payment_due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    promo_response_due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    queued_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
    )
    promoted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    late_cancel: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    refund_resolution: Mapped[str] = mapped_column(
        refund_resolution_enum,
        nullable=False,
        default=RefundResolutionType.PENDING.value,
        server_default=text("'pending'"),
    )
    refund_resolved_by_user_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        nullable=True,
    )
    refund_resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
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
        onupdate=_utc_now_expr(),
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
    preset_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    venue_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    game_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    status: Mapped[str] = mapped_column(
        game_status_enum,
        nullable=False,
        default=GameStatus.OPEN.value,
        server_default=text("'open'"),
    )
    settings_override: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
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
        server_default=text("'member'"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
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
        onupdate=_utc_now_expr(),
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
    use_scoreboard: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    settings: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )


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
    username: Mapped[str | None] = mapped_column(Text, nullable=True)
    first_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=_utc_now_expr(),
        onupdate=_utc_now_expr(),
    )


__all__ = [
    "CommunityReadModel",
    "GameReadModel",
    "GameSignupModel",
    "NON_SIGNUP_GAME_STATUSES",
    "NOT_STARTED_GAME_STATUSES",
    "PlayerReadModel",
    "SIGNUP_KINDS",
    "SignupKind",
    "UserReadModel",
    "VenueReadModel",
]
