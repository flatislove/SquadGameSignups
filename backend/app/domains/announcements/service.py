from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import UnauthorizedError
from backend.app.domains.announcements.models import Announcement
from backend.app.domains.announcements.repository import AnnouncementsRepository
from backend.app.domains.announcements.schemas import AnnouncementCreateRequest
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.notifications.service import NotificationsService


def _build_announcement_text(
    *,
    community_title: str,
    title: str,
    payload: AnnouncementCreateRequest,
    venue_name: str | None = None,
    venue_map_link: str | None = None,
) -> str:
    lines: list[str] = [f"<b>{community_title}: {title}</b>"]

    details: list[str] = []
    if payload.game_date is not None:
        details.append(f"Дата: {payload.game_date.isoformat()}")
    if payload.start_time is not None and payload.end_time is not None:
        details.append(
            f"Время: {payload.start_time.strftime('%H:%M')}–{payload.end_time.strftime('%H:%M')}"
        )
    elif payload.start_time is not None:
        details.append(f"Начало: {payload.start_time.strftime('%H:%M')}")
    if payload.slots_count:
        details.append(f"Слотов: {payload.slots_count}")
    if venue_name:
        venue_line = f"Площадка: {venue_name}"
        if venue_map_link:
            venue_line += f" ({venue_map_link})"
        details.append(venue_line)
    if payload.price is not None:
        details.append(f"Стоимость: {payload.price:g}")
    if payload.organizer:
        details.append(f"Организатор: {payload.organizer.strip()}")
    if payload.payment_details:
        details.append(f"Реквизиты: {payload.payment_details.strip()}")

    if details:
        lines.append("")
        lines.extend(details)

    custom_body = (payload.body or "").strip()
    if custom_body:
        lines.append("")
        lines.append(custom_body)

    return "\n".join(lines)


class AnnouncementsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = AnnouncementsRepository(session)
        self.auth_repo = AuthRepository(session)
        self.communities_service = CommunitiesService(session)
        self.notifications_service = NotificationsService(session)

    async def list_announcements(self, community_id: UUID, tg_user_id: int) -> list[Announcement]:
        await self.communities_service.ensure_member(community_id, tg_user_id)
        return await self.repo.list_by_community(community_id)

    async def create_announcement(
        self,
        tg_user_id: int,
        payload: AnnouncementCreateRequest,
    ) -> Announcement:
        community = await self.communities_service.get_community_or_404(payload.community_id)
        await self.communities_service.ensure_manager(payload.community_id, tg_user_id)

        author = await self.auth_repo.get_by_tg_user_id(tg_user_id)
        if author is None:
            raise UnauthorizedError("Authenticated user not found")

        clean_title = payload.title.strip()
        clean_body = (payload.body or "").strip()

        target_chats: list[int] = list(dict.fromkeys(payload.target_chat_ids or []))
        fallback_chat_id = getattr(community, "chat_id", None)
        if not target_chats and fallback_chat_id is not None:
            target_chats = [int(fallback_chat_id)]

        normalized_mode = (
            "immediate" if payload.publish_mode == "now" else payload.publish_mode
        )

        should_enqueue_now = normalized_mode != "scheduled" or (
            payload.publish_at is not None
            and payload.publish_at
            <= datetime.now(
                payload.publish_at.tzinfo if payload.publish_at.tzinfo else timezone.utc
            )
        )

        create_kwargs: dict[str, object] = {
            "community_id": payload.community_id,
            "author_user_id": author.id,
        }

        if hasattr(Announcement, "created_by_user_id") and "author_user_id" not in Announcement.__table__.columns:
            create_kwargs["created_by_user_id"] = author.id
        if hasattr(Announcement, "title"):
            create_kwargs["title"] = clean_title
        if hasattr(Announcement, "body"):
            create_kwargs["body"] = clean_body
        if hasattr(Announcement, "status"):
            create_kwargs["status"] = "published" if should_enqueue_now else "scheduled"

        optional_fields = {
            "game_id": getattr(payload, "game_id", None),
            "venue_id": payload.venue_id,
            "game_date": payload.game_date,
            "start_time": payload.start_time,
            "end_time": payload.end_time,
            "slots_count": payload.slots_count,
            "price": payload.price,
            "organizer": payload.organizer.strip() if payload.organizer else None,
            "payment_details": (
                payload.payment_details.strip() if payload.payment_details else None
            ),
            "publish_mode": normalized_mode,
            "publish_at": payload.publish_at,
            "target_chat_ids": target_chats,
        }

        for field_name, value in optional_fields.items():
            if hasattr(Announcement, field_name):
                create_kwargs[field_name] = value

        announcement = await self.repo.create_announcement(**create_kwargs)  # type: ignore[arg-type]

        community_title = (
            getattr(community, "title", None)
            or getattr(community, "name", None)
            or "Group"
        )
        announcement_title = getattr(announcement, "title", None) or clean_title
        text = _build_announcement_text(
            community_title=community_title,
            title=announcement_title,
            payload=payload,
        )

        if should_enqueue_now and hasattr(self.notifications_service, "enqueue_chat_notification"):
            for chat_id in target_chats:
                await self.notifications_service.enqueue_chat_notification(
                    chat_id=chat_id,
                    message_text=text,
                    idempotency_prefix=f"announcement:{announcement.id}",
                )

        await self.session.commit()
        await self.session.refresh(announcement)
        return announcement