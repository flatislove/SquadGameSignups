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

    async def list_announcements(self, community_id: int, tg_user_id: int) -> list[Announcement]:
        await self.communities_service.ensure_member(community_id, tg_user_id)
        return await self.repo.list_by_community(community_id)

    async def create_announcement(
        self,
        tg_user_id: int,
        payload: AnnouncementCreateRequest,
    ) -> Announcement:
        community = await self.communities_service.get_community_or_404(payload.community_id)
        await self.communities_service.ensure_manager(payload.community_id, tg_user_id)

        announcement = await self.repo.create_announcement(
            community_id=payload.community_id,
            author_user_id=tg_user_id,
            title=payload.title.strip(),
            body=payload.body.strip(),
        )

        community_title = getattr(community, "title", None) or getattr(community, "name", "Group")
        text = f"<b>{community_title}: {announcement.title}</b>\n\n{announcement.body}"

        if hasattr(self.notifications_service, "enqueue_chat_notification"):
            await self.notifications_service.enqueue_chat_notification(
                chat_id=community.chat_id,
                message_text=text,
                idempotency_prefix=f"announcement:{announcement.id}",
            )

        await self.session.commit()
        await self.session.refresh(announcement)
        return announcement