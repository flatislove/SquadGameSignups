from __future__ import annotations

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, String, text
from sqlalchemy.dialects.postgresql import ENUM as PG_ENUM
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base
from backend.app.domains.communities.models import CommunityRole

community_role_enum = PG_ENUM(
    *(role.value for role in CommunityRole),
    name="community_role",
    schema="public",
    create_type=False,
)


def _utc_now_expr():
    return text("timezone('utc'::text, now())")


class Participant(Base):
    __tablename__ = "players"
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
    user_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    telegram_id: Mapped[int | None] = mapped_column(
        BigInteger,
        index=True,
        nullable=True,
    )
    telegram_username: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
    )
    name: Mapped[str] = mapped_column(
        String(160),
        nullable=False,
    )
    role: Mapped[str] = mapped_column(
        community_role_enum,
        nullable=False,
        default=CommunityRole.MEMBER.value,
        server_default=text(f"'{CommunityRole.MEMBER.value}'"),
    )
    gender: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="unknown",
        server_default=text("'unknown'"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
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
    def tg_user_id(self) -> int | None:
        return self.telegram_id

    @tg_user_id.setter
    def tg_user_id(self, value: int | None) -> None:
        self.telegram_id = value
