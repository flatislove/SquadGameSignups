from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation
import html
import json
import logging
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError, ConflictError, NotFoundError, UnauthorizedError
from backend.app.core.time import utc_now
from backend.app.domains.announcements.models import Announcement
from backend.app.domains.announcements.repository import AnnouncementsRepository
from backend.app.domains.announcements.schemas import AnnouncementCreateRequest, AnnouncementUpdateRequest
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


def _to_utc_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc)
    return dt.replace(tzinfo=timezone.utc)


def _is_due_now(publish_at: datetime | None, now_dt: datetime) -> bool:
    aware_target = _to_utc_aware(publish_at)
    if aware_target is None:
        return False
    aware_now = _to_utc_aware(now_dt) or now_dt
    return aware_target <= aware_now


def _extract_description(payload: Any) -> str:
    desc = getattr(payload, "description", None)
    if isinstance(desc, str) and desc.strip():
        return desc.strip()
    body = getattr(payload, "body", None)
    if isinstance(body, str) and body.strip():
        return body.strip()
    return ""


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
    clean_title = title.strip()
    header = (
        f"<b>{safe_community}: {html.escape(clean_title)}</b>"
        if clean_title and clean_title != safe_community
        else f"<b>{safe_community}</b>"
    )
    lines: list[str] = [header]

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
        details.append(f"Площадка: {html.escape(venue_name)}")
    if venue_map_link and venue_map_link.startswith(("http://", "https://")):
        details.append(f"Карта: {html.escape(venue_map_link)}")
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
        self.notifications_service = NotificationsService(session, bot=bot)

    async def _enqueue_event(
        self,
        *,
        event_type: str,
        aggregate_type: str = "announcement",
        aggregate_id: UUID,
        payload: dict[str, Any],
        run_at: datetime | None = None,
    ) -> None:
        utc_run_at = _to_utc_aware(run_at)
        await self.session.execute(
            text("""
                INSERT INTO public.outbox_events (
                    event_type,
                    aggregate_type,
                    aggregate_id,
                    payload,
                    status,
                    next_retry_at
                )
                VALUES (
                    :event_type,
                    :aggregate_type,
                    :aggregate_id,
                    CAST(:payload AS jsonb),
                    'pending',
                    COALESCE(:run_at, timezone('utc'::text, now()))
                )
            """),
            {
                "event_type": event_type,
                "aggregate_type": aggregate_type,
                "aggregate_id": str(aggregate_id),
                "payload": json.dumps(payload),
                "run_at": utc_run_at,
            },
        )

    async def _schedule_payment_reminders(
        self,
        *,
        game_id: UUID,
        reminders: list[Any] | None,
    ) -> None:
        if not reminders:
            return
        for item in reminders:
            remind_at = getattr(item, "remind_at", None)
            if remind_at is None and isinstance(item, dict):
                remind_at = item.get("remind_at")
            if remind_at is None:
                continue
            if isinstance(remind_at, str):
                remind_at = datetime.fromisoformat(remind_at)
            aware_remind_at = _to_utc_aware(remind_at)
            if aware_remind_at is None:
                continue
            await self._enqueue_event(
                event_type="payment.reminder",
                aggregate_type="game",
                aggregate_id=game_id,
                payload={"game_id": str(game_id), "remind_at": aware_remind_at.isoformat()},
                run_at=aware_remind_at,
            )

    async def _send_or_edit(self, announcement: Announcement, text_value: str) -> list[dict[str, int]]:
        if self.bot is None:
            raise AppError("BOT_UNAVAILABLE", "Telegram bot instance is not configured", status_code=503)
        saved = announcement.published_messages if isinstance(announcement.published_messages, list) else []
        messages = [item for item in saved if isinstance(item, dict)]
        try:
            if messages:
                first = messages[0]
                await self.bot.edit_message_text(
                    chat_id=int(first["chat_id"]),
                    message_id=int(first["message_id"]),
                    text=text_value,
                    parse_mode="HTML",
                )
                return messages
        except Exception:
            logger.info("Cannot edit announcement message id=%s; publishing a replacement", announcement.id, exc_info=True)
        try:
            sent = await self.bot.send_message(
                chat_id=int(announcement.target_chat_id),
                text=text_value,
                parse_mode="HTML",
            )
        except Exception as exc:
            raise AppError("TELEGRAM_SEND_FAILED", "Не удалось отправить анонс в Telegram", status_code=502) from exc
        return [{"chat_id": int(announcement.target_chat_id), "message_id": int(sent.message_id)}]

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
            or getattr(community, "name", None)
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
        publish_at = _to_utc_aware(getattr(payload, "publish_at", None))
        now_dt = utc_now()
        publish_now = normalized_mode != "scheduled" or _is_due_now(publish_at, now_dt)
        description_text = _extract_description(payload)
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
                announcement_title = (clean_title or game.title or community_title).strip()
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
                    body=description_text,
                )

                if publish_now:
                    announcement.published_messages = await self._send_or_edit(announcement, announcement_text)
                    announcement.status = "published"
                else:
                    await self._enqueue_event(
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

                await self._schedule_payment_reminders(
                    game_id=game.id,
                    reminders=getattr(payload, "payment_reminders", None),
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
        announcement = await self.repo.get_by_id(announcement_id)
        if announcement is None:
            raise NotFoundError("Announcement not found")
        game = await self.games_repo.get_by_id(announcement.game_id)
        if game is None:
            raise NotFoundError("Game not found")
        await self.communities_service.ensure_manager(game.community_id, tg_user_id)

        raw_mode = payload.publish_mode or announcement.publish_mode
        mode = "immediate" if raw_mode == "now" else str(raw_mode)
        publish_at = _to_utc_aware(
            payload.publish_at if payload.publish_at is not None else getattr(game, "publish_at", None)
        )

        values: dict[str, Any] = {"publish_mode": mode}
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
                raise NotFoundError("Venue not found in community")
            game.venue_id = payload.venue_id
        if publish_at is not None and hasattr(game, "publish_at"):
            game.publish_at = publish_at

        await self.repo.update_announcement(announcement, **values)
        await self._schedule_payment_reminders(
            game_id=game.id,
            reminders=getattr(payload, "payment_reminders", None),
        )

        description_text = _extract_description(payload)
        community = await self.communities_service.get_community_or_404(game.community_id)
        venue_id = getattr(payload, "venue_id", None) or game.venue_id
        venue_name, venue_map_link = await self._get_venue_info(game.community_id, venue_id)
        announcement_title = ((payload.title or game.title or community.title) or "").strip()
        text_value = _build_announcement_text(
            community_title=community.title,
            title=announcement_title,
            game=game,
            player_limit=getattr(payload, "slots_count", None),
            entry_fee=_parse_optional_decimal(getattr(payload, "price", None)),
            organizer_name=getattr(payload, "organizer", None),
            payment_details=getattr(payload, "payment_details", None),
            venue_name=venue_name,
            venue_map_link=venue_map_link,
            body=description_text,
        )
        if mode == "scheduled" and not _is_due_now(publish_at, utc_now()):
            await self._enqueue_event(
                event_type="announcement.publish",
                aggregate_type="announcement",
                aggregate_id=announcement.id,
                payload={
                    "announcement_id": str(announcement.id),
                    "title": announcement_title,
                    "body": description_text,
                    "player_limit": getattr(payload, "slots_count", None),
                    "entry_fee": str(_parse_optional_decimal(getattr(payload, "price", None)))
                    if getattr(payload, "price", None) is not None
                    else None,
                    "organizer_name": getattr(payload, "organizer", None),
                    "payment_details": getattr(payload, "payment_details", None),
                },
                run_at=publish_at,
            )
        else:
            announcement.published_messages = await self._send_or_edit(announcement, text_value)
            announcement.status = "published"
        await self.session.commit()
        await self.session.refresh(announcement)
        setattr(announcement, "community_id", game.community_id)
        setattr(announcement, "title", announcement_title)
        setattr(announcement, "body", description_text)
        setattr(announcement, "description", description_text or None)
        setattr(announcement, "publish_at", publish_at)
        return announcement

    async def enqueue_due_payment_reminders(self, hours_before: int = 24) -> int:
        rows = (
            await self.session.execute(
                text("""
                    SELECT id, game_date, start_time
                    FROM public.games
                    WHERE status IN ('scheduled', 'open', 'live')
                      AND (game_date + start_time) <= timezone('utc'::text, now()) + make_interval(hours => :hours)
                      AND (game_date + start_time) > timezone('utc'::text, now())
                """),
                {"hours": max(1, int(hours_before))},
            )
        ).mappings().all()
        for row in rows:
            await self._enqueue_event(
                event_type="payment.reminder",
                aggregate_type="game",
                aggregate_id=row["id"],
                payload={"game_id": str(row["id"]), "hours_before": max(1, int(hours_before))},
            )
        await self.session.commit()
        return len(rows)

    async def process_due_outbox_events(self, batch_size: int = 50) -> int:
        if self.bot is None:
            raise AppError("BOT_UNAVAILABLE", "Telegram bot instance is not configured", status_code=503)
        rows = (
            await self.session.execute(
                text("""
                    SELECT id, event_type, aggregate_type, aggregate_id, payload, attempts
                    FROM public.outbox_events
                    WHERE status IN ('pending', 'failed') AND next_retry_at <= timezone('utc'::text, now())
                    ORDER BY created_at, id
                    LIMIT :limit FOR UPDATE SKIP LOCKED
                """),
                {"limit": max(1, min(int(batch_size), 200))},
            )
        ).mappings().all()
        processed = 0
        for row in rows:
            try:
                payload = (
                    row["payload"]
                    if isinstance(row["payload"], dict)
                    else json.loads(row["payload"] or "{}")
                )
                if row["event_type"] == "announcement.publish":
                    announcement = await self.repo.get_by_id(UUID(str(payload["announcement_id"])))
                    if announcement is None or announcement.status == "cancelled":
                        raise NotFoundError("Announcement not found")
                    game = await self.games_repo.get_by_id(announcement.game_id)
                    if game is None:
                        raise NotFoundError("Game not found")
                    community = await self.communities_service.get_community_or_404(game.community_id)
                    venue_name, venue_map_link = await self._get_venue_info(game.community_id, game.venue_id)
                    message = _build_announcement_text(
                        community_title=community.title,
                        title=str(payload.get("title") or game.title or community.title),
                        game=game,
                        player_limit=payload.get("player_limit"),
                        entry_fee=_parse_optional_decimal(payload.get("entry_fee")),
                        organizer_name=payload.get("organizer_name"),
                        payment_details=payload.get("payment_details"),
                        venue_name=venue_name,
                        venue_map_link=venue_map_link,
                        body=str(payload.get("body") or ""),
                    )
                    announcement.published_messages = await self._send_or_edit(announcement, message)
                    announcement.status = "published"
                elif row["event_type"] == "payment.reminder":
                    game_id = UUID(str(payload["game_id"]))
                    recipients = (
                        await self.session.execute(
                            text("""
                                SELECT p.telegram_id
                                FROM public.game_signups gs
                                JOIN public.players p ON p.id = gs.player_id
                                WHERE gs.game_id = :game_id
                                  AND gs.signup_status = 'confirmed'
                                  AND gs.payment_status IN ('unpaid', 'pending', 'rejected')
                                  AND p.telegram_id IS NOT NULL
                            """),
                            {"game_id": game_id},
                        )
                    ).scalars().all()
                    for recipient in dict.fromkeys(int(value) for value in recipients):
                        await self.bot.send_message(
                            chat_id=recipient,
                            text="Напоминание: подтвердите оплату за ближайшую игру.",
                        )
                    await self.session.execute(
                        text("""
                            UPDATE public.games
                            SET payment_reminders = COALESCE(payment_reminders, '[]'::jsonb) || CAST(:record AS jsonb)
                            WHERE id = :game_id
                        """),
                        {
                            "game_id": game_id,
                            "record": json.dumps(
                                [
                                    {
                                        "sent_at": utc_now().isoformat(),
                                        "hours_before": payload.get("hours_before"),
                                    }
                                ]
                            ),
                        },
                    )
                elif row["event_type"] == "report.publish":
                    await self.bot.send_message(
                        chat_id=int(payload["chat_id"]),
                        text=str(payload["message"]),
                        parse_mode="HTML",
                    )
                else:
                    raise AppError("UNSUPPORTED_OUTBOX_EVENT", "Unsupported outbox event", status_code=400)
                await self.session.execute(
                    text(
                        "UPDATE public.outbox_events SET status = 'sent', processed_at = timezone('utc'::text, now()), attempts = attempts + 1, last_error = NULL WHERE id = :id"
                    ),
                    {"id": row["id"]},
                )
                processed += 1
            except Exception as exc:
                await self.session.execute(
                    text("""
                        UPDATE public.outbox_events
                        SET status = 'failed', attempts = attempts + 1, last_error = :error,
                            next_retry_at = timezone('utc'::text, now()) + make_interval(secs => LEAST(300, 30 * (attempts + 1)))
                        WHERE id = :id
                    """),
                    {"id": row["id"], "error": str(exc)[:500]},
                )
                logger.warning("Failed outbox event id=%s type=%s", row["id"], row["event_type"], exc_info=True)
        await self.session.commit()
        return processed
