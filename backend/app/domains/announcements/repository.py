from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.announcements.models import Announcement


class AnnouncementsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_by_community(self, community_id: int) -> list[Announcement]:
        stmt = (
            select(Announcement)
            .where(Announcement.community_id == community_id)
            .order_by(Announcement.created_at.desc(), Announcement.id.desc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create_announcement(
        self,
        *,
        community_id: int,
        author_user_id: int,
        title: str,
        body: str,
    ) -> Announcement:
        item = Announcement(
            community_id=community_id,
            author_user_id=author_user_id,
            title=title,
            body=body,
        )
        self.session.add(item)
        await self.session.flush()
        return item