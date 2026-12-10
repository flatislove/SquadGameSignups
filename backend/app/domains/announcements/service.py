from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation
import html
import logging
from typing import Any
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, NotFoundError, UnauthorizedError
from backend.app.core.time import utc_now
from backend.app.domains.announcements.models import Announcement
from backend.app.domains.announcements.repository import AnnouncementsRepository
from backend.app.domains.announcements.schemas import AnnouncementCreateRequest
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.models import Game, GameStatus
from backend.app.domains.games.presets import resolve_community_preset
from backend.app.domains.games.repository import GamesRepository
from backend.app.domains.notifications.service import NotificationsService
from backend.app.domains.venues.repository import VenuesRepository

logger = logging.getLogger(__name__)


def _resolve_game_window(
    payload: AnnouncementCreateRequest,
    default_start_time: time | None = None,
    default_end_time: time | None = None,
) -> tuple[date, time, time]:
    raw_date = getattr(payload, "game_date", None)
    raw_start = getattr(payload, "start_time", None)
    raw_end = getattr(payload, "end_time", None)

    game_date = raw_date or utc_now().date()
    start_time = raw_start or default_start_time or time(19, 0)
    end_time = raw_end or default_end_time

    if end_time is None or end_time <= start_time:
        start_dt = datetime.combine(game_date, start_time)
        end_dt = start_dt + timedelta(hours=2)
        end_time = time(23, 59, 59) if end_dt.date() != game_date else end_dt.time()

    return game_date, start_time, end_time


def _parse_optional_decimal(value: Any) -> Decimal | None:
    if value is None:
        return None
    if isinstance(value, Decimal):
        return value if value.is_finite() else None
    try:
        parsed = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        return None
    return parsed if parsed.is_finite() else None


def _is_due_now(publish_at: datetime | None, now_dt: datetime) -> bool:
    if publish_at is None:
        return False
    aware_now = now_dt if now_dt.tzinfo is not None else now_dt.replace(tzinfo=timezone.utc)
    aware_target = (
        publish_at.astimezone(timezone.utc)
        if publish_at.tzinfo is not None
        else publish_at.replace(tzinfo=timezone.utc)
    )
    return aware_target <= aware_now


def _build_announcement_text(
    *,
    community_title: str,
    title: str,
    game: Game,
    player_limit: int | None = None,
    entry_fee: Decimal | None = None,
    organizer_name: str | None = None,
    payment_details: str | None = None,
    venue_name: str | None = None,
    venue_map_link: str | None = None,
    body: str | None = None,
) -> str:
    safe_community = html.escape(community_title.strip())
    safe_title = html.escape(title.strip())
    lines: list[str] = [f"<b>{safe_community}: {safe_title}</b>"]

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
        venue_line = f"Площадка: {html.escape(venue_name)}"
        if venue_map_link:
            venue_line += f" ({html.escape(venue_map_link)})"
        details.append(venue_line)
    if entry_fee is not None:
        details.append(f"Стоимость: {entry_fee:g}")

    clean_organizer = (organizer_name or "").strip()
    if clean_organizer:
        details.append(f"Организатор: {html.escape(clean_organizer)}")

    clean_payment_details = (payment_details or "").strip()
    if clean_payment_details:
        details.append(f"Реквизиты: {html.escape(clean_payment_details)}")

    if details:
        lines.append("")
        lines.extend(details)

    custom_body = (body or "").strip()
    if custom_body:
        lines.append("")
        lines.append(html.escape(custom_body))

    return "\n".join(lines)


class AnnouncementsService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = AnnouncementsRepository(session)
        self.games_repo = GamesRepository(session)
        self.venues_repo = VenuesRepository(session)
        self.auth_repo = AuthRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)
        self.notifications_service = NotificationsService(session)

    async def _get_venue_info(
        self,
        community_id: UUID,
        venue_id: UUID | None,
    ) -> tuple[str | None, str | None]:
        if venue_id is None:
            return None, None

        venue = await self.venues_repo.get_by_id_in_community(community_id, venue_id)
        if venue is None:
            return None, None

        name = (getattr(venue, "name", None) or "").strip() or None
        map_link = (getattr(venue, "map_link", None) or "").strip() or None
        return name, map_link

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
        preset: dict[str, Any] | None = None,
    ) -> Game:
        if payload.game_id is not None:
            game = await self.games_repo.get_by_id(payload.game_id)
            if game is None:
                raise NotFoundError("Game not found")
            if game.community_id != payload.community_id:
                raise ConflictError("Game belongs to another community")
            if hasattr(self.repo, "get_by_game_id"):
                existing = await self.repo.get_by_game_id(game.id)
                if existing is not None:
                    raise ConflictError("Announcement for this game already exists")
            return game

        game_date, start_time, end_time = _resolve_game_window(
            payload,
            default_start_time=preset.get("default_start_time") if preset else None,
            default_end_time=preset.get("default_end_time") if preset else None,
        )
        venue_id = getattr(payload, "venue_id", None) or (
            preset.get("default_venue_id") if preset else None
        )
        if venue_id is not None:
            venue = await self.venues_repo.get_by_id_in_community(payload.community_id, venue_id)
            if venue is None:
                raise NotFoundError("Venue not found in community")

        preset_id = preset["id"] if preset is not None else getattr(payload, "preset_id", None)
        clean_title = (
            getattr(payload, "title", None)
            or getattr(community, "title", None)
            or "Game"
        ).strip()

        return await self.games_repo.create_game(
            community_id=payload.community_id,
            preset_id=preset_id,
            venue_id=venue_id,
            title=clean_title,
            game_date=game_date,
            start_time=start_time,
            end_time=end_time,
            status=GameStatus.OPEN.value,
        )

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

        requested_preset_id = getattr(payload, "preset_id", None)
        preset = await resolve_community_preset(
            self.session,
            payload.community_id,
            requested_preset_id,
            raise_if_missing=requested_preset_id is not None,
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
        now_dt = utc_now()
        should_enqueue_now = normalized_mode != "scheduled" or _is_due_now(publish_at, now_dt)

        try:
            async with self.session.begin_nested():
                game = await self._resolve_game(
                    community=community,
                    payload=payload,
                    preset=preset,
                )

                if preset is None and getattr(game, "preset_id", None) is not None:
                    preset = await resolve_community_preset(
                        self.session,
                        payload.community_id,
                        game.preset_id,
                        raise_if_missing=False,
                    )

                announcement = await self.repo.create_announcement(
                    game_id=game.id,
                    community_id=payload.community_id,
                    target_chat_id=target_chat_id,
                    created_by_user_id=author.id,
                    status="published" if should_enqueue_now else "scheduled",
                    publish_mode=normalized_mode,
                )

                venue_name, venue_map_link = await self._get_venue_info(
                    payload.community_id,
                    game.venue_id,
                )
                payload_slots = getattr(payload, "slots_count", None)
                player_limit = (
                    int(payload_slots)
                    if payload_slots is not None
                    else (
                        int(preset["default_player_limit"])
                        if preset is not None and preset.get("default_player_limit") is not None
                        else None
                    )
                )

                entry_fee = _parse_optional_decimal(getattr(payload, "price", None))
                if entry_fee is None and preset is not None:
                    entry_fee = _parse_optional_decimal(preset.get("default_entry_fee"))

                organizer_name = (
                    getattr(payload, "organizer", None)
                    or (str(preset.get("organizer_name") or "") if preset is not None else None)
                )
                payment_details = (
                    getattr(payload, "payment_details", None)
                    or (str(preset.get("payment_details") or "") if preset is not None else None)
                )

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
                    organizer_name=organizer_name,
                    payment_details=payment_details,
                    venue_name=venue_name,
                    venue_map_link=venue_map_link,
                    body=getattr(payload, "body", None),
                )

                if should_enqueue_now and hasattr(
                    self.notifications_service, "enqueue_chat_notification"
                ):
                    await self.notifications_service.enqueue_chat_notification(
                        chat_id=target_chat_id,
                        message_text=announcement_text,
                        idempotency_prefix=f"announcement:{announcement.id}",
                    )

            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            logger.warning(
                "IntegrityError creating announcement in community_id=%s by tg_user_id=%s",
                payload.community_id,
                tg_user_id,
                exc_info=True,
            )
            raise ConflictError("Announcement or game already exists") from exc

        await self.session.refresh(announcement)
        setattr(announcement, "community_id", payload.community_id)
        return announcement
