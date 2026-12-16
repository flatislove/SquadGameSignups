from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, NotFoundError, UnauthorizedError
from backend.app.core.time import utc_now
from backend.app.domains.announcements.announcement_format import (
    build_announcement_text,
    build_signup_keyboard,
    extract_description,
    is_due_now,
    parse_optional_decimal,
    resolve_game_window,
    to_utc_aware,
)
from backend.app.domains.announcements.announcement_outbox import AnnouncementOutboxService
from backend.app.domains.announcements.announcement_publisher import AnnouncementPublisher
from backend.app.domains.announcements.models import Announcement
from backend.app.domains.announcements.repository import AnnouncementsRepository
from backend.app.domains.announcements.schemas import AnnouncementCreateRequest, AnnouncementUpdateRequest
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.models import Game, GameSignup, GameStatus
from backend.app.domains.games.presets import resolve_community_preset
from backend.app.domains.games.repository import GamesRepository
from backend.app.domains.notifications.service import NotificationsService
from backend.app.domains.venues.repository import VenuesRepository

logger = logging.getLogger(__name__)


class AnnouncementsService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = AnnouncementsRepository(session)
        self.games_repo = GamesRepository(session)
        self.venues_repo = VenuesRepository(session)
        self.auth_repo = AuthRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)
        self.notifications_service = NotificationsService(session, bot=bot)
        self.publisher = AnnouncementPublisher(bot=bot)
        self.outbox = AnnouncementOutboxService(
            session,
            bot=bot,
            repo=self.repo,
            games_repo=self.games_repo,
            venues_repo=self.venues_repo,
            count_signups=self._count_active_signups,
            send_or_edit=self.publisher.send_or_edit,
            count_signup_breakdown=self._count_signup_breakdown,
        )

    async def _count_signup_breakdown(self, game_id: UUID) -> tuple[int, int]:
        stmt = select(
            func.coalesce(
                func.sum(case((GameSignup.signup_status == "confirmed", 1), else_=0)),
                0,
            ),
            func.coalesce(
                func.sum(case((GameSignup.signup_status == "reserve", 1), else_=0)),
                0,
            ),
        ).where(
            GameSignup.game_id == game_id,
            GameSignup.signup_status != "cancelled",
        )
        result = await self.session.execute(stmt)
        confirmed_raw, reserve_raw = result.one()
        confirmed_count = int(confirmed_raw or 0)
        reserve_count = int(reserve_raw or 0)
        logger.debug(
            "Signup breakdown for game_id=%s: confirmed=%s reserve=%s",
            game_id,
            confirmed_count,
            reserve_count,
        )
        return confirmed_count, reserve_count

    async def _count_active_signups(self, game_id: UUID) -> int:
        confirmed_count, reserve_count = await self._count_signup_breakdown(game_id)
        count = confirmed_count + reserve_count
        logger.debug("Active signups count for game_id=%s: %s", game_id, count)
        return count

    async def _get_venue_info(
        self,
        community_id: UUID,
        venue_id: UUID | None,
    ) -> tuple[str | None, str | None]:
        if venue_id is None:
            logger.debug("No venue_id specified for community_id=%s", community_id)
            return None, None

        venue = await self.venues_repo.get_by_id_in_community(community_id, venue_id)
        if venue is None:
            logger.warning("Venue not found in community_id=%s venue_id=%s", community_id, venue_id)
            return None, None

        name = (getattr(venue, "name", None) or "").strip() or None
        map_link = (getattr(venue, "map_link", None) or "").strip() or None
        logger.debug(
            "Resolved venue_id=%s in community_id=%s: name=%r has_map_link=%s",
            venue_id,
            community_id,
            name,
            bool(map_link),
        )
        return name, map_link

    async def list_announcements(self, community_id: UUID, tg_user_id: int) -> list[Announcement]:
        logger.info("Listing announcements community_id=%s tg_user_id=%s", community_id, tg_user_id)
        await self.communities_service.ensure_member(community_id, tg_user_id)
        items = await self.repo.list_by_community(community_id)
        for item in items:
            setattr(item, "community_id", community_id)
        logger.info("Found %s announcements for community_id=%s", len(items), community_id)
        return items

    async def _resolve_game(
        self,
        *,
        community: object,
        payload: AnnouncementCreateRequest,
        preset: dict[str, Any] | None = None,
    ) -> Game:
        if payload.game_id is not None:
            logger.info(
                "Resolving existing game_id=%s for announcement in community_id=%s",
                payload.game_id,
                payload.community_id,
            )
            game = await self.games_repo.get_by_id(payload.game_id)
            if game is None:
                logger.warning("Existing game_id=%s not found", payload.game_id)
                raise NotFoundError("Game not found")
            if game.community_id != payload.community_id:
                logger.warning(
                    "Game game_id=%s belongs to community_id=%s, expected=%s",
                    game.id,
                    game.community_id,
                    payload.community_id,
                )
                raise ConflictError("Game belongs to another community")
            if hasattr(self.repo, "get_by_game_id"):
                existing = await self.repo.get_by_game_id(game.id)
                if existing is not None:
                    logger.warning(
                        "Announcement already exists for game_id=%s announcement_id=%s",
                        game.id,
                        existing.id,
                    )
                    raise ConflictError("Announcement for this game already exists")
            return game

        game_date, start_time, end_time = resolve_game_window(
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
                logger.warning("Venue venue_id=%s not found in community_id=%s", venue_id, payload.community_id)
                raise NotFoundError("Venue not found in community")

        preset_id = preset["id"] if preset is not None else getattr(payload, "preset_id", None)
        clean_title = (
            getattr(payload, "title", None)
            or getattr(community, "title", None)
            or getattr(community, "name", None)
            or "Game"
        ).strip()

        logger.info(
            "Creating game for announcement community_id=%s preset_id=%s venue_id=%s date=%s start=%s end=%s title=%r",
            payload.community_id,
            preset_id,
            venue_id,
            game_date,
            start_time,
            end_time,
            clean_title,
        )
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
        logger.info(
            "Create announcement started tg_user_id=%s community_id=%s preset_id=%s venue_id=%s publish_mode=%s target_chat_id=%s",
            tg_user_id,
            payload.community_id,
            getattr(payload, "preset_id", None),
            getattr(payload, "venue_id", None),
            payload.publish_mode,
            payload.target_chat_id,
        )
        community = await self.communities_service.get_community_or_404(payload.community_id)
        await self.communities_service.ensure_manager(payload.community_id, tg_user_id)

        author = await self.auth_repo.get_by_tg_user_id(tg_user_id)
        if author is None:
            logger.warning("Author not found for tg_user_id=%s", tg_user_id)
            raise UnauthorizedError("Authenticated user not found")

        requested_preset_id = getattr(payload, "preset_id", None)
        preset = await resolve_community_preset(
            self.session,
            payload.community_id,
            requested_preset_id,
            raise_if_missing=requested_preset_id is not None,
        )
        logger.debug("Resolved preset for community_id=%s: %s", payload.community_id, preset.get("id") if preset else None)

        target_chat_id = payload.target_chat_id
        if target_chat_id is None:
            fallback_chat_id = getattr(community, "chat_id", None)
            if fallback_chat_id is None:
                logger.error("No target_chat_id or community.chat_id for community_id=%s", payload.community_id)
                raise ConflictError("Target chat ID is not configured for community")
            target_chat_id = int(fallback_chat_id)

        normalized_mode = (
            "immediate" if payload.publish_mode == "now" else payload.publish_mode
        )
        publish_at = to_utc_aware(getattr(payload, "publish_at", None))
        now_dt = utc_now()
        publish_now = normalized_mode != "scheduled" or is_due_now(publish_at, now_dt)
        description_text = extract_description(payload)
        clean_title = (getattr(payload, "title", None) or "").strip()

        try:
            async with self.session.begin_nested():
                game = await self._resolve_game(
                    community=community,
                    payload=payload,
                    preset=preset,
                )

                if clean_title and clean_title != (game.title or "").strip() and hasattr(game, "title"):
                    game.title = clean_title
                if publish_at is not None and hasattr(game, "publish_at"):
                    game.publish_at = publish_at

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
                    status="draft" if publish_now else "scheduled",
                    publish_mode=normalized_mode,
                    title=clean_title,
                    body=description_text,
                )
                logger.info(
                    "Created announcement record announcement_id=%s game_id=%s target_chat_id=%s publish_now=%s",
                    announcement.id,
                    game.id,
                    target_chat_id,
                    publish_now,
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
                confirmed_count, reserve_count = await self._count_signup_breakdown(game.id)
                signups_count = confirmed_count + reserve_count

                entry_fee = parse_optional_decimal(getattr(payload, "price", None))
                if entry_fee is None and preset is not None:
                    entry_fee = parse_optional_decimal(preset.get("default_entry_fee"))

                organizer_name = (
                    getattr(payload, "organizer", None)
                    or (str(preset.get("organizer_name") or "") if preset is not None else None)
                )
                payment_details = (
                    getattr(payload, "payment_details", None)
                    or (str(preset.get("payment_details") or "") if preset is not None else None)
                )

                announcement_title = (clean_title or game.title or "").strip()
                announcement_text = build_announcement_text(
                    title=announcement_title,
                    game=game,
                    player_limit=player_limit,
                    signups_count=signups_count,
                    entry_fee=entry_fee,
                    organizer_name=organizer_name,
                    payment_details=payment_details,
                    venue_name=venue_name,
                    venue_map_link=venue_map_link,
                    body=description_text,
                )
                reply_markup = build_signup_keyboard(game)

                if publish_now:
                    announcement.published_messages = await self.publisher.send_or_edit(
                        announcement,
                        announcement_text,
                        reply_markup=reply_markup,
                        confirmed_count=confirmed_count,
                        player_limit=player_limit,
                        reserve_count=reserve_count,
                    )
                    announcement.status = "published"
                else:
                    await self.outbox.enqueue_event(
                        event_type="announcement.publish",
                        aggregate_type="announcement",
                        aggregate_id=announcement.id,
                        payload={
                            "announcement_id": str(announcement.id),
                            "title": announcement_title,
                            "body": description_text,
                            "player_limit": player_limit,
                            "entry_fee": str(entry_fee) if entry_fee is not None else None,
                            "organizer_name": organizer_name,
                            "payment_details": payment_details,
                        },
                        run_at=publish_at,
                    )

                await self.outbox.schedule_payment_reminders(
                    game_id=game.id,
                    reminders=getattr(payload, "payment_reminders", None),
                )

            await self.session.commit()
            logger.info("Committed announcement announcement_id=%s status=%s", announcement.id, announcement.status)
        except IntegrityError as exc:
            await self.session.rollback()
            logger.warning(
                "IntegrityError creating announcement in community_id=%s by tg_user_id=%s: %s",
                payload.community_id,
                tg_user_id,
                exc,
                exc_info=True,
            )
            raise ConflictError("Announcement or game already exists") from exc

        await self.session.refresh(announcement)
        setattr(announcement, "community_id", payload.community_id)
        setattr(announcement, "title", announcement_title)
        setattr(announcement, "body", description_text)
        setattr(announcement, "description", description_text or None)
        setattr(announcement, "publish_at", publish_at)
        return announcement

    async def update_announcement(
        self,
        announcement_id: UUID,
        tg_user_id: int,
        payload: AnnouncementUpdateRequest,
    ) -> Announcement:
        logger.info("Updating announcement_id=%s by tg_user_id=%s", announcement_id, tg_user_id)
        announcement = await self.repo.get_by_id(announcement_id)
        if announcement is None:
            logger.warning("Announcement not found announcement_id=%s", announcement_id)
            raise NotFoundError("Announcement not found")
        game = await self.games_repo.get_by_id(announcement.game_id)
        if game is None:
            logger.warning(
                "Game not found for announcement_id=%s game_id=%s",
                announcement_id,
                announcement.game_id,
            )
            raise NotFoundError("Game not found")
        await self.communities_service.ensure_manager(game.community_id, tg_user_id)

        raw_mode = payload.publish_mode or announcement.publish_mode
        mode = "immediate" if raw_mode == "now" else str(raw_mode)
        publish_at = to_utc_aware(
            payload.publish_at if payload.publish_at is not None else getattr(game, "publish_at", None)
        )

        description_text = extract_description(payload)
        announcement_title = ((payload.title or game.title) or "").strip()

        values: dict[str, Any] = {
            "publish_mode": mode,
            "title": announcement_title,
            "body": description_text,
        }
        if payload.target_chat_id is not None:
            values["target_chat_id"] = payload.target_chat_id
        if mode == "scheduled":
            values["status"] = "scheduled"

        if payload.title is not None and payload.title.strip() and hasattr(game, "title"):
            game.title = payload.title.strip()
        if getattr(payload, "game_date", None) is not None and hasattr(game, "game_date"):
            game.game_date = payload.game_date
        if getattr(payload, "start_time", None) is not None and hasattr(game, "start_time"):
            game.start_time = payload.start_time
        if getattr(payload, "end_time", None) is not None and hasattr(game, "end_time"):
            game.end_time = payload.end_time
        if getattr(payload, "venue_id", None) is not None and hasattr(game, "venue_id"):
            venue = await self.venues_repo.get_by_id_in_community(game.community_id, payload.venue_id)
            if venue is None:
                logger.warning("Venue venue_id=%s not found in community_id=%s", payload.venue_id, game.community_id)
                raise NotFoundError("Venue not found in community")
            game.venue_id = payload.venue_id
        if publish_at is not None and hasattr(game, "publish_at"):
            game.publish_at = publish_at

        await self.repo.update_announcement(announcement, **values)
        await self.outbox.schedule_payment_reminders(
            game_id=game.id,
            reminders=getattr(payload, "payment_reminders", None),
        )

        preset = await resolve_community_preset(
            self.session,
            game.community_id,
            game.preset_id,
            raise_if_missing=False,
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
        confirmed_count, reserve_count = await self._count_signup_breakdown(game.id)
        signups_count = confirmed_count + reserve_count

        entry_fee = parse_optional_decimal(getattr(payload, "price", None))
        if entry_fee is None and preset is not None:
            entry_fee = parse_optional_decimal(preset.get("default_entry_fee"))

        organizer_name = (
            getattr(payload, "organizer", None)
            if getattr(payload, "organizer", None) is not None
            else (str(preset.get("organizer_name") or "") if preset is not None else None)
        )
        payment_details = (
            getattr(payload, "payment_details", None)
            if getattr(payload, "payment_details", None) is not None
            else (str(preset.get("payment_details") or "") if preset is not None else None)
        )

        venue_id = getattr(payload, "venue_id", None) or game.venue_id
        venue_name, venue_map_link = await self._get_venue_info(game.community_id, venue_id)
        text_value = build_announcement_text(
            title=announcement_title,
            game=game,
            player_limit=player_limit,
            signups_count=signups_count,
            entry_fee=entry_fee,
            organizer_name=organizer_name,
            payment_details=payment_details,
            venue_name=venue_name,
            venue_map_link=venue_map_link,
            body=description_text,
        )
        reply_markup = build_signup_keyboard(game)

        if mode == "scheduled" and not is_due_now(publish_at, utc_now()):
            await self.outbox.enqueue_event(
                event_type="announcement.publish",
                aggregate_type="announcement",
                aggregate_id=announcement.id,
                payload={
                    "announcement_id": str(announcement.id),
                    "title": announcement_title,
                    "body": description_text,
                    "player_limit": player_limit,
                    "entry_fee": str(entry_fee) if entry_fee is not None else None,
                    "organizer_name": organizer_name,
                    "payment_details": payment_details,
                },
                run_at=publish_at,
            )
        else:
            announcement.published_messages = await self.publisher.send_or_edit(
                announcement,
                text_value,
                reply_markup=reply_markup,
                confirmed_count=confirmed_count,
                player_limit=player_limit,
                reserve_count=reserve_count,
            )
            announcement.status = "published"
        await self.session.commit()
        await self.session.refresh(announcement)
        logger.info("Updated announcement_id=%s status=%s", announcement.id, announcement.status)
        setattr(announcement, "community_id", game.community_id)
        setattr(announcement, "title", announcement_title)
        setattr(announcement, "body", description_text)
        setattr(announcement, "description", description_text or None)
        setattr(announcement, "publish_at", publish_at)
        return announcement

    async def refresh_announcement_signups(self, game_id: UUID) -> None:
        if self.bot is None:
            logger.debug("Skipping refresh_announcement_signups for game_id=%s: bot is None", game_id)
            return
        announcement = await self.repo.get_by_game_id(game_id)
        if announcement is None or announcement.status != "published":
            logger.debug(
                "Skipping refresh_announcement_signups for game_id=%s: announcement=%s status=%s",
                game_id,
                getattr(announcement, "id", None),
                getattr(announcement, "status", None),
            )
            return
        game = await self.games_repo.get_by_id(game_id)
        if game is None:
            logger.warning("Skipping refresh_announcement_signups: game_id=%s not found", game_id)
            return
        preset = await resolve_community_preset(
            self.session,
            game.community_id,
            game.preset_id,
            raise_if_missing=False,
        )
        player_limit = (
            int(preset["default_player_limit"])
            if preset is not None and preset.get("default_player_limit") is not None
            else None
        )
        entry_fee = parse_optional_decimal(preset.get("default_entry_fee")) if preset else None
        organizer_name = str(preset.get("organizer_name") or "") if preset else None
        payment_details = str(preset.get("payment_details") or "") if preset else None
        venue_name, venue_map_link = await self._get_venue_info(game.community_id, game.venue_id)
        confirmed_count, reserve_count = await self._count_signup_breakdown(game.id)
        signups_count = confirmed_count + reserve_count

        saved_title = (getattr(announcement, "title", None) or game.title or "").strip()
        saved_body = str(getattr(announcement, "body", None) or "")

        message = build_announcement_text(
            title=saved_title,
            game=game,
            player_limit=player_limit,
            signups_count=signups_count,
            entry_fee=entry_fee,
            organizer_name=organizer_name,
            payment_details=payment_details,
            venue_name=venue_name,
            venue_map_link=venue_map_link,
            body=saved_body,
        )
        logger.info(
            "Refreshing announcement signups for game_id=%s announcement_id=%s signups_count=%s (confirmed=%s, reserve=%s)",
            game_id,
            announcement.id,
            signups_count,
            confirmed_count,
            reserve_count,
        )
        updated_messages = await self.publisher.send_or_edit(
            announcement,
            message,
            reply_markup=build_signup_keyboard(game),
            confirmed_count=confirmed_count,
            player_limit=player_limit,
            reserve_count=reserve_count,
        )
        if hasattr(self.repo, "update_announcement"):
            await self.repo.update_announcement(
                announcement,
                published_messages=updated_messages,
                status="published",
            )
        else:
            announcement.published_messages = updated_messages
            announcement.status = "published"
        await self.session.flush()

    async def enqueue_due_payment_reminders(self, hours_before: int = 24) -> int:
        return await self.outbox.enqueue_due_payment_reminders(hours_before=hours_before)

    async def process_due_outbox_events(self, batch_size: int = 50) -> int:
        return await self.outbox.process_due_events(batch_size=batch_size)
