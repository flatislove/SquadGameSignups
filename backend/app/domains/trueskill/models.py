from __future__ import annotations

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base


def _utc_now_expr():
    return text("timezone('utc'::text, now())")


class PlayerRating(Base):
    __tablename__ = "player_ratings"
    __table_args__ = (
        UniqueConstraint("community_id", "player_id", name="uq_player_ratings_community_player"),
        Index("ix_player_ratings_community_mu", "community_id", "mu"),
    )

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
    player_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("players.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    mu: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=25.0,
        server_default=text("25.0"),
    )
    sigma: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=8.333,
        server_default=text("8.333"),
    )
    games_played: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    last_match_at: Mapped[datetime | None] = mapped_column(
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

    @property
    def conservative_rating(self) -> float:
        return round(float(self.mu) - 3.0 * float(self.sigma), 4)
