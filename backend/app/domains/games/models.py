from __future__ import annotations

import enum
import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    JSON,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base


class GameStatus(str, enum.Enum):
    OPEN = "open"
    TEAMS_BALANCED = "teams_balanced"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class Game(Base):
    __tablename__ = "games"

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    community_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("communities.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    # По умолчанию 18 игроков (3 команды по 6), один сет до 18 очков, без замен и исключений
    max_players: Mapped[int] = mapped_column(Integer, default=18, nullable=False)
    points_to_win: Mapped[int] = mapped_column(Integer, default=18, nullable=False)
    allow_substitutions: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    allow_player_bench_exclusion: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    # Получатель перевода может задаваться отдельно для конкретной игры/сбора
    payment_recipient: Mapped[str | None] = mapped_column(String(256), nullable=True)

    status: Mapped[GameStatus] = mapped_column(
        Enum(GameStatus, name="game_status"),
        default=GameStatus.OPEN,
        nullable=False,
    )
    balanced_teams: Mapped[list[list[uuid.UUID]] | None] = mapped_column(JSON, nullable=True)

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


class GameSignup(Base):
    __tablename__ = "game_signups"
    __table_args__ = (
        UniqueConstraint("game_id", "user_id", name="uq_game_signup_game_user"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    game_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("games.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    team_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    signed_up_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )