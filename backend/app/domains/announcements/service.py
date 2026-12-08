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
    game_date = payload.game_date or datetime.now().astimezone().date()
    start_time = payload.start_time or default_start_time or time(19, 0)
    end_time = payload.end_time

    if end_time is None or end_time <= start_time:
        start_dt = datetime.combine(game_date, start_time)
        end_dt = start_dt + timedelta(hours=2)
        end_time = time(23, 59, 59) if end_dt.date() != game_date else end_dt.time()

    return game_date, start_time, end_time


def _build_announcement_text(
    *,
    community_title: str,
    title: str,
    payload: AnnouncementCreateRequest,
    game: Game,
    venue_name: str | None = None,
    venue_map_link: str | None = None,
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
    if game.player_limit:
        details.append(f"Слотов: {game.player_limit}")
    if venue_name:
        venue_line = f"Площадка: {venue_name}"
        if venue_map_link:
            venue_line += f" ({venue_map_link})"
        details.append(venue_line)
    if game.entry_fee is not None:
        details.append(f"Стоимость: {game.entry_fee:g}")
    if game.organizer_name:
        details.append(f"Организатор: {game.organizer_name}")
    if game.payment_details:
        details.append(f"Реквизиты: {game.payment_details}")

    if details:
        lines.append("")
        lines.extend(details)

    custom_body = (payload.body or "").strip()
    if custom_body:
        lines.append("")
        lines.append(custom_body)

    return "\n".join(lines)


def _attach_game_fields(
    announcement: Announcement,
    game: Game,
    *,
    title: str,
    body: str,
) -> Announcement:
    extra_values: dict[str, object] = {
        "community_id": game.community_id,
        "title": title,
        "body": body,
        "venue_id": game.venue_id,
        "game_date": game.game_date,
        "start_time": game.start_time,
        "end_time": game.end_time,
        "slots_count": game.player_limit,
        "price": game.entry_fee,
        "organizer": game.organizer_name or None,
        "payment_details": game.payment_details or None,
    }
    for attr, val in extra_values.items():
        setattr(announcement, attr, val)
    return announcement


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
        payload: AnnouncementCreateRequest,
    ) -> tuple[str | None, str | None]:
        payload_name = getattr(payload, "venue_name", None)
        payload_link = getattr(payload, "venue_map_link", None)
        fallback_name = (
            payload_name.strip()
            if isinstance(payload_name, str) and payload_name.strip()
            else None
        )
        fallback_link = (
            payload_link.strip()
            if isinstance(payload_link, str) and payload_link.strip()
            else None
        )
        if venue_id is None:
            return fallback_name, fallback_link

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
            return fallback_name, fallback_link

        name = (row.name or "").strip() or fallback_name
        map_link = (row.map_link or "").strip() or fallback_link
        return name, map_link

    async def list_announcements(self, community_id: UUID, tg_user_id: int) -> list[Announcement]:
        await self.communities_service.ensure_member(community_id, tg_user_id)
        items = await self.repo.list_by_community(community_id)
        if not items:
            return []

        game_ids = list({item.game_id for item in items if item.game_id is not None})
        games_by_id: dict[UUID, Game] = {}
        if game_ids:
            stmt = select(Game).where(Game.id.in_(game_ids))
            for g in (await self.session.execute(stmt)).scalars().all():
                games_by_id[g.id] = g

        for item in items:
            game = games_by_id.get(item.game_id)
            if game is not None:
                setattr(item, "community_id", game.community_id)
                resolved_title = game.title or getattr(item, "title", None) or ""
                _attach_game_fields(
                    item,
                    game,
                    title=resolved_title,
                    body=getattr(item, "body", None) or "",
                )
            else:
                setattr(item, "community_id", community_id)
        return items

    async def _resolve_game(
        self,
        *,
        community: object,
        payload: AnnouncementCreateRequest,
        clean_title: str,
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
        default_limit = getattr(community, "default_player_limit", 18) or 18
        player_limit = payload.slots_count if payload.slots_count > 0 else default_limit
        entry_fee = payload.price if payload.price is not None else Decimal("0.00")
        venue_id = payload.venue_id or getattr(community, "default_venue_id", None)

        game = Game(
            id=uuid.uuid4(),
            community_id=payload.community_id,
            venue_id=venue_id,
            title=clean_title,
            game_date=game_date,
            start_time=start_time,
            end_time=end_time,
            entry_fee=entry_fee,
            player_limit=player_limit,
            organizer_name=(payload.organizer or "").strip(),
            payment_details=(payload.payment_details or "").strip(),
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

        clean_title = payload.title.strip()
        clean_body = (payload.body or "").strip()
        game = await self._resolve_game(
            community=community,
            payload=payload,
            clean_title=clean_title,
        )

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
            "game_id": game.id,
            "author_user_id": author.id,
        }

        if (
            hasattr(Announcement, "created_by_user_id")
            and "author_user_id" not in Announcement.__table__.columns
        ):
            create_kwargs["created_by_user_id"] = author.id
        if hasattr(Announcement, "status"):
            create_kwargs["status"] = "published" if should_enqueue_now else "scheduled"
        if hasattr(Announcement, "publish_mode"):
            create_kwargs["publish_mode"] = normalized_mode
        if hasattr(Announcement, "publish_at"):
            create_kwargs["publish_at"] = payload.publish_at
        if hasattr(Announcement, "target_chat_ids"):
            create_kwargs["target_chat_ids"] = target_chats

        announcement = await self.repo.create_announcement(**create_kwargs)  # type: ignore[arg-type]

        venue_name, venue_map_link = await self._get_venue_info(game.venue_id, payload)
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
            game=game,
            venue_name=venue_name,
            venue_map_link=venue_map_link,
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
        setattr(announcement, "community_id", game.community_id)
        return _attach_game_fields(
            announcement,
            game,
            title=clean_title,
            body=clean_body,
        )