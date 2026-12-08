from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, NotFoundError, UnauthorizedError
from backend.app.domains.announcements.models import Announcement
from backend.app.domains.announcements.repository import AnnouncementsRepository
from backend.app.domains.announcements.schemas import AnnouncementCreateRequest
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.models import Game, GameStatus
from backend.app.domains.notifications.service import NotificationsService


def _resolve_game_window(
    payload: AnnouncementCreateRequest,
    default_start_time: time | None = None,
) -> tuple[date, time, time]:
    raw_date = getattr(payload, "game_date", None)
    raw_start = getattr(payload, "start_time", None)
    raw_end = getattr(payload, "end_time", None)

    game_date = raw_date or datetime.now().astimezone().date()
    start_time = raw_start or default_start_time or time(19, 0)
    end_time = raw_end

    if end_time is None or end_time <= start_time:
        start_dt = datetime.combine(game_date, start_time)
        end_dt = start_dt + timedelta(hours=2)
        end_time = time(23, 59, 59) if end_dt.date() != game_date else end_dt.time()

    return game_date, start_time, end_time


def _build_announcement_text(
    *,
    community_title: str,
    title: str,
    game: Game,
    player_limit: int | None = None,
    entry_fee: Decimal | None = None,
    venue_name: str | None = None,
    venue_map_link: str | None = None,
    body: str | None = None,
) -> str:
    lines: list[str] = [f"<b>{community_title}: {title}</b>"]

    details: list[str] = []
    if game.game_date is not None:
        details.append(f"Дата: {game.game_date.isoformat()}")
    if game.start_time is not None and game.end_time is not None:
        details.append(
            f"Время: {game.start_time.strftime('%H:%M')}–{game.end_time.strftime('%H:%M')}"
        )
    elif game.start_time is not None:
        details.append(f"Начало: {game.start_time.strftime('%H:%M')}")
    if player_limit:
        details.append(f"Слотов: {player_limit}")
    if venue_name:
        venue_line = f"Площадка: {venue_name}"
        if venue_map_link:
            venue_line += f" ({venue_map_link})"
        details.append(venue_line)
    if entry_fee is not None:
        details.append(f"Стоимость: {entry_fee:g}")
    organizer_name = getattr(game, "organizer_name", None)
    if organizer_name:
        details.append(f"Организатор: {organizer_name}")
    payment_details = getattr(game, "payment_details", None)
    if payment_details:
        details.append(f"Реквизиты: {payment_details}")

    if details:
        lines.append("")
        lines.extend(details)

    custom_body = (body or "").strip()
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

    async def _get_venue_info(
        self,
        venue_id: UUID | None,
    ) -> tuple[str | None, str | None]:
        if venue_id is None:
            return None, None

        row = (
            await self.session.execute(
                text(
                    """
                    SELECT name, map_link
                    FROM public.venues
                    WHERE id = :venue_id
                    LIMIT 1
                    """
                ),
                {"venue_id": venue_id},
            )
        ).first()
        if row is None:
            return None, None

        name = (row.name or "").strip() or None
        map_link = (row.map_link or "").strip() or None
        return name, map_link

    async def _get_preset_limits(
        self,
        preset_id: UUID | None,
    ) -> tuple[int | None, Decimal | None]:
        if preset_id is None:
            return None, None

        row = (
            await self.session.execute(
                text(
                    """
                    SELECT player_limit, entry_fee
                    FROM public.community_game_presets
                    WHERE id = :preset_id
                    LIMIT 1
                    """
                ),
                {"preset_id": preset_id},
            )
        ).first()
        if row is None:
            return None, None

        return row.player_limit, row.entry_fee

    async def list_announcements(self, community_id: UUID, tg_user_id: int) -> list[Announcement]:
        await self.communities_service.ensure_member(community_id, tg_user_id)
        items = await self.repo.list_by_community(community_id)
        for item in items:
            setattr(item, "community_id", community_id)
        return items

    async def _resolve_game(
        self,
        *,
        community: object,
        payload: AnnouncementCreateRequest,
    ) -> Game:
        if payload.game_id is not None:
            game = (
                await self.session.execute(select(Game).where(Game.id == payload.game_id))
            ).scalar_one_or_none()
            if game is None:
                raise NotFoundError("Game not found")
            if game.community_id != payload.community_id:
                raise ConflictError("Game belongs to another community")
            return game

        game_date, start_time, end_time = _resolve_game_window(
            payload,
            default_start_time=getattr(community, "default_start_time", None),
        )
        venue_id = getattr(payload, "venue_id", None) or getattr(community, "default_venue_id", None)
        preset_id = getattr(payload, "preset_id", None)
        clean_title = (
            getattr(payload, "title", None)
            or getattr(community, "title", None)
            or "Game"
        ).strip()

        game = Game(
            id=uuid.uuid4(),
            community_id=payload.community_id,
            venue_id=venue_id,
            preset_id=preset_id,
            title=clean_title,
            game_date=game_date,
            start_time=start_time,
            end_time=end_time,
            status=GameStatus.OPEN.value,
        )
        self.session.add(game)
        await self.session.flush()
        return game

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

        game = await self._resolve_game(
            community=community,
            payload=payload,
        )

        target_chat_id = payload.target_chat_id
        if target_chat_id is None:
            fallback_chat_id = getattr(community, "chat_id", None)
            if fallback_chat_id is None:
                raise ConflictError("Target chat ID is not configured for community")
            target_chat_id = int(fallback_chat_id)

        normalized_mode = (
            "immediate" if payload.publish_mode == "now" else payload.publish_mode
        )
        publish_at = getattr(payload, "publish_at", None)
        should_enqueue_now = normalized_mode != "scheduled" or (
            publish_at is not None
            and publish_at
            <= datetime.now(publish_at.tzinfo if publish_at.tzinfo else timezone.utc)
        )

        announcement = await self.repo.create_announcement(
            game_id=game.id,
            community_id=payload.community_id,
            target_chat_id=target_chat_id,
            created_by_user_id=author.id,
            status="published" if should_enqueue_now else "scheduled",
            publish_mode=normalized_mode,
        )

        venue_name, venue_map_link = await self._get_venue_info(game.venue_id)
        player_limit, entry_fee = await self._get_preset_limits(getattr(game, "preset_id", None))
        community_title = (
            getattr(community, "title", None)
            or getattr(community, "name", None)
            or "Group"
        )
        announcement_title = (game.title or community_title).strip()
        announcement_text = _build_announcement_text(
            community_title=community_title,
            title=announcement_title,
            game=game,
            player_limit=player_limit,
            entry_fee=entry_fee,
            venue_name=venue_name,
            venue_map_link=venue_map_link,
            body=getattr(payload, "body", None),
        )

        if should_enqueue_now and hasattr(self.notifications_service, "enqueue_chat_notification"):
            await self.notifications_service.enqueue_chat_notification(
                chat_id=target_chat_id,
                message_text=announcement_text,
                idempotency_prefix=f"announcement:{announcement.id}",
            )

        await self.session.commit()
        await self.session.refresh(announcement)
        setattr(announcement, "community_id", payload.community_id)
        return announcement