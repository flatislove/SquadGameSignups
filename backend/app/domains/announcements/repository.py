from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from typing import Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.announcements.models import Announcement

PublishMode = Literal["immediate", "now", "scheduled"]


class AnnouncementsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_by_community(self, community_id: UUID) -> list[Announcement]:
        stmt = (
            select(Announcement)
            .where(Announcement.community_id == community_id)
            .order_by(Announcement.created_at.desc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create_announcement(
        self,
        *,
        community_id: UUID,
        author_user_id: UUID | None = None,
        created_by_user_id: UUID | None = None,
        game_id: UUID | None = None,
        title: str | None = None,
        body: str | None = None,
        venue_id: UUID | None = None,
        game_date: date | None = None,
        start_time: time | None = None,
        end_time: time | None = None,
        slots_count: int | None = None,
        price: Decimal | None = None,
        organizer: str | None = None,
        payment_details: str | None = None,
        status: str | None = None,
        publish_mode: PublishMode | str | None = None,
        publish_at: datetime | None = None,
        target_chat_ids: list[int] | None = None,
    ) -> Announcement:
        resolved_author_id = created_by_user_id if created_by_user_id is not None else author_user_id
        normalized_publish_mode = (
            "immediate" if publish_mode == "now" else publish_mode
        )

        fields: dict[str, object] = {
            "community_id": community_id,
            "created_by_user_id": resolved_author_id,
            "game_id": game_id,
            "title": title,
            "body": body,
            "venue_id": venue_id,
            "game_date": game_date,
            "start_time": start_time,
            "end_time": end_time,
            "slots_count": slots_count,
            "price": price,
            "organizer": organizer,
            "payment_details": payment_details,
            "status": status,
            "publish_mode": normalized_publish_mode,
            "publish_at": publish_at,
            "target_chat_ids": target_chat_ids,
        }

        model_kwargs = {
            key: value
            for key, value in fields.items()
            if value is not None and hasattr(Announcement, key)
        }

        item = Announcement(**model_kwargs)
        self.session.add(item)
        await self.session.flush()
        return item