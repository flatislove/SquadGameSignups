from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.announcements.models import Announcement
from backend.app.domains.announcements.repository import AnnouncementsRepository
from backend.app.domains.announcements.schemas import AnnouncementCreateRequest
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.notifications.service import NotificationsService


class AnnouncementsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = AnnouncementsRepository(session)
        self.communities_service = CommunitiesService(session)
        self.notifications_service = NotificationsService(session)

    async def list_announcements(self, community_id: int, user_id: int) -> list[Announcement]:
        await self.communities_service.ensure_member(community_id, user_id)
        return await self.repo.list_by_community(community_id)

    async def create_announcement(
        self,
        user_id: int,
        payload: AnnouncementCreateRequest,
    ) -> Announcement:
        community = await self.communities_service.get_community_or_404(payload.community_id)
        await self.communities_service.ensure_manager(payload.community_id, user_id)

        announcement = await self.repo.create_announcement(
            community_id=payload.community_id,
            author_user_id=user_id,
            title=payload.title.strip(),
            body=payload.body.strip(),
        )

        members = await self.communities_service.list_members(payload.community_id, user_id)
        recipient_ids = [m.user_id for m in members]
        if recipient_ids:
            text = f"<b>{community.name}: {announcement.title}</b>\n\n{announcement.body}"
            await self.notifications_service.enqueue_users_notification(
                user_ids=recipient_ids,
                message_text=text,
                idempotency_prefix=f"announcement:{announcement.id}",
            )

        await self.session.commit()
        await self.session.refresh(announcement)
        return announcement