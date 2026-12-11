from __future__ import annotations

import enum
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, DateTime, ForeignKey, Text, text
from sqlalchemy.dialects.postgresql import ENUM as PG_ENUM
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base


class AnnouncementStatus(str, enum.Enum):
    DRAFT = "draft"
    SCHEDULED = "scheduled"
    PUBLISHED = "published"
    CANCELLED = "cancelled"


class AnnouncementPublishMode(str, enum.Enum):
    IMMEDIATE = "immediate"
    SCHEDULED = "scheduled"


announcement_status_enum = PG_ENUM(
    AnnouncementStatus.DRAFT.value,
    AnnouncementStatus.SCHEDULED.value,
    AnnouncementStatus.PUBLISHED.value,
    AnnouncementStatus.CANCELLED.value,
    name="announcement_status",
    schema="public",
    create_type=False,
)

announcement_publish_mode_enum = PG_ENUM(
    AnnouncementPublishMode.IMMEDIATE.value,
    AnnouncementPublishMode.SCHEDULED.value,
    name="announcement_publish_mode",
    schema="public",
    create_type=False,
)


def _utc_now_expr():
    return text("timezone('utc'::text, now())")


class Announcement(Base):
    __tablename__ = "announcements"
    __table_args__ = {"extend_existing": True}

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    game_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("games.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    target_chat_id: Mapped[int] = mapped_column(
        BigInteger,
        index=True,
        nullable=False,
    )
    status: Mapped[str] = mapped_column(
        announcement_status_enum,
        nullable=False,
        default=AnnouncementStatus.DRAFT.value,
        server_default=text(f"'{AnnouncementStatus.DRAFT.value}'"),
    )
    publish_mode: Mapped[str] = mapped_column(
        announcement_publish_mode_enum,
        nullable=False,
        default=AnnouncementPublishMode.IMMEDIATE.value,
        server_default=text(f"'{AnnouncementPublishMode.IMMEDIATE.value}'"),
    )
    title: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default=text("''"))
    body: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default=text("''"))
    publish_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    published_messages: Mapped[list[Any] | dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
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
    def author_user_id(self) -> UUID | None:
        return self.created_by_user_id

    @author_user_id.setter
    def author_user_id(self, value: UUID | None) -> None:
        self.created_by_user_id = value

    @property
    def normalized_status(self) -> str:
        return self.status.value if isinstance(self.status, enum.Enum) else str(self.status)

    @property
    def normalized_publish_mode(self) -> str:
        return (
            self.publish_mode.value
            if isinstance(self.publish_mode, enum.Enum)
            else str(self.publish_mode)
        )
