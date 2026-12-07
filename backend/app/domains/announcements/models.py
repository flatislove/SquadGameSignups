from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, DateTime, ForeignKey, ForeignKeyConstraint, func
from sqlalchemy.dialects.postgresql import ARRAY as PG_ARRAY
from sqlalchemy.dialects.postgresql import ENUM as PG_ENUM
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base

announcement_status_enum = PG_ENUM(
    "draft",
    "scheduled",
    "published",
    "cancelled",
    name="announcement_status",
    schema="public",
    create_type=False,
)

announcement_publish_mode_enum = PG_ENUM(
    "immediate",
    "scheduled",
    name="announcement_publish_mode",
    schema="public",
    create_type=False,
)


class Announcement(Base):
    __tablename__ = "announcements"
    __table_args__ = (
        ForeignKeyConstraint(
            ["game_id", "community_id"],
            ["games.id", "games.community_id"],
            name="fk_announcements_game_community",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=func.gen_random_uuid(),
    )
    game_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        index=True,
        nullable=False,
    )
    community_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("communities.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    target_chat_ids: Mapped[list[int]] = mapped_column(
        PG_ARRAY(BigInteger),
        nullable=False,
        server_default="{}",
        default=list,
    )
    status: Mapped[str] = mapped_column(
        announcement_status_enum,
        nullable=False,
        server_default="draft",
        default="draft",
    )
    publish_mode: Mapped[str] = mapped_column(
        announcement_publish_mode_enum,
        nullable=False,
        server_default="immediate",
        default="immediate",
    )
    publish_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    published_messages: Mapped[dict[str, Any] | list[Any]] = mapped_column(
        JSONB,
        nullable=False,
        server_default="{}",
        default=dict,
    )
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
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

    @property
    def author_user_id(self) -> UUID | None:
        return self.created_by_user_id

    @author_user_id.setter
    def author_user_id(self, value: UUID | None) -> None:
        self.created_by_user_id = value