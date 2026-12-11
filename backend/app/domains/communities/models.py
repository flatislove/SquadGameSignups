from __future__ import annotations

import enum
from datetime import datetime, time
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Time,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB as PG_JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base


class CommunityRole(str, enum.Enum):
    CREATOR = "creator"
    ADMINISTRATOR = "administrator"
    MEMBER = "member"


def _utc_now_expr():
    return text("timezone('utc'::text, now())")


class Community(Base):
    __tablename__ = "communities"
    __table_args__ = {"extend_existing": True}

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    chat_id: Mapped[int] = mapped_column(BigInteger, unique=True, index=True, nullable=False)
    chat_type: Mapped[str] = mapped_column(
        String(32),
        default="group",
        server_default=text("'group'"),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        server_default=text("true"),
        nullable=False,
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


class CommunityGamePreset(Base):
    __tablename__ = "community_game_presets"
    __table_args__ = {"extend_existing": True}

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    community_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("communities.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    name: Mapped[str] = mapped_column(
        String(128),
        default="Основной пресет",
        server_default=text("'Основной пресет'"),
        nullable=False,
    )
    default_player_limit: Mapped[int] = mapped_column(
        Integer,
        default=18,
        server_default=text("18"),
        nullable=False,
    )
    default_entry_fee: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        default=Decimal("0.00"),
        server_default=text("0.00"),
        nullable=False,
    )
    default_start_time: Mapped[time | None] = mapped_column(
        Time,
        default=time(19, 0),
        nullable=True,
    )
    default_end_time: Mapped[time | None] = mapped_column(
        Time,
        default=time(22, 0),
        nullable=True,
    )
    default_venue_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("venues.id", ondelete="SET NULL"),
        nullable=True,
    )
    game_day_weekday: Mapped[int | None] = mapped_column(
        SmallInteger,
        nullable=True,
    )
    organizer_name: Mapped[str] = mapped_column(
        String(128),
        default="",
        server_default=text("''"),
        nullable=False,
    )
    payment_details: Mapped[str] = mapped_column(
        String(512),
        default="",
        server_default=text("''"),
        nullable=False,
    )
    settings: Mapped[dict[str, Any]] = mapped_column(
        PG_JSONB,
        default=dict,
        server_default=text("'{\"use_scoreboard\": false}'::jsonb"),
        nullable=False,
    )
    is_default: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        server_default=text("true"),
        nullable=False,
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

    @property
    def use_scoreboard(self) -> bool:
        raw = self.settings if isinstance(self.settings, dict) else {}
        return bool(raw.get("use_scoreboard", False))

    @use_scoreboard.setter
    def use_scoreboard(self, value: bool) -> None:
        updated = dict(self.settings) if isinstance(self.settings, dict) else {}
        updated["use_scoreboard"] = bool(value)
        self.settings = updated


CommunityPreset = CommunityGamePreset
