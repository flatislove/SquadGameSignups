from __future__ import annotations

from datetime import datetime
import json
import logging
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError, NotFoundError
from backend.app.core.time import utc_now
from backend.app.domains.announcements.announcement_format import (
    build_announcement_text,
    build_signup_keyboard,
    parse_optional_decimal,
    to_utc_aware,
)

logger = logging.getLogger(__name__)

_REFRESH_EVENT_TYPES = {"announcement.refresh", "announcement.update", "game.signups_changed"}


class AnnouncementOutboxService:
    def __init__(
        self,
        session: AsyncSession,
        *,
        bot: Any | None = None,
        repo: Any,
        games_repo: Any,
        venues_repo: Any,
        count_signups: Any,
        send_or_edit: Any,
        count_signup_breakdown: Any | None = None,
    ) -> None:
        self.session = session
        self.bot = bot
        self.repo = repo
        self.games_repo = games_repo
        self.venues_repo = venues_repo
        self._count_active_signups = count_signups
        self._send_or_edit = send_or_edit
        self._count_signup_breakdown = count_signup_breakdown

    async def enqueue_event(
        self,
        *,
        event_type: str,
        aggregate_type: str = "announcement",
        aggregate_id: UUID,
        payload: dict[str, Any],
        run_at: datetime | None = None,
    ) -> None:
        utc_run_at = to_utc_aware(run_at)
        logger.info(
            "Enqueuing outbox event type=%s aggregate_type=%s aggregate_id=%s run_at=%s",
            event_type,
            aggregate_type,
            aggregate_id,
            utc_run_at.isoformat() if utc_run_at else None,
        )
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
                "payload": json.dumps(payload, default=str),
                "run_at": utc_run_at,
            },
        )

    async def enqueue_announcement_refresh(
        self,
        *,
        game_id: UUID,
        confirmed_count: int | None = None,
        reserve_count: int | None = None,
        run_at: datetime | None = None,
    ) -> None:
        payload: dict[str, Any] = {"game_id": str(game_id)}
        await self.enqueue_event(
            event_type="announcement.refresh",
            aggregate_type="game",
            aggregate_id=game_id,
            payload=payload,
            run_at=run_at,
        )

    async def _get_signup_counts(self, game_id: UUID) -> tuple[int, int, int]:
        if self._count_signup_breakdown is not None:
            confirmed_raw, reserve_raw = await self._count_signup_breakdown(game_id)
            confirmed_count = max(0, int(confirmed_raw))
            reserve_count = max(0, int(reserve_raw))
            return confirmed_count, reserve_count, confirmed_count + reserve_count

        signups_count = max(0, int(await self._count_active_signups(game_id)))
        return signups_count, 0, signups_count

    async def _persist_published_state(
        self,
        announcement: Any,
        published_messages: list[dict[str, int]],
    ) -> None:
        if hasattr(self.repo, "update_announcement"):
            await self.repo.update_announcement(
                announcement,
                published_messages=published_messages,
                status="published",
            )
            return

        announcement.published_messages = published_messages
        announcement.status = "published"
        for method_name in ("save", "update", "mark_published"):
            method = getattr(self.repo, method_name, None)
            if callable(method):
                await method(announcement)
                return

    @staticmethod
    def _parse_published_messages(raw_messages: Any) -> list[dict[str, int]]:
        parsed = raw_messages
        if isinstance(parsed, str):
            try:
                parsed = json.loads(parsed)
            except Exception:
                return []
        if not isinstance(parsed, list):
            return []
        return [item for item in parsed if isinstance(item, dict)]

    async def _publish_single_announcement(
        self,
        announcement: Any,
        *,
        game: Any,
        venue_name: str | None,
        venue_map_link: str | None,
        confirmed_count: int,
        reserve_count: int,
        signups_count: int,
        override_payload: dict[str, Any] | None = None,
    ) -> None:
        extra = override_payload or {}
        title = str(
            extra.get("title")
            or getattr(announcement, "title", None)
            or getattr(game, "title", None)
            or ""
        )
        body = str(
            extra.get("body")
            if extra.get("body") is not None
            else (getattr(announcement, "body", None) or "")
        )

        player_limit_raw = (
            extra.get("player_limit")
            if extra.get("player_limit") is not None
            else getattr(game, "player_limit", None)
        )
        player_limit = int(player_limit_raw) if player_limit_raw is not None else None

        entry_fee_raw = (
            extra.get("entry_fee")
            if extra.get("entry_fee") is not None
            else getattr(game, "entry_fee", None)
        )
        organizer_name = (
            extra.get("organizer_name")
            if extra.get("organizer_name") is not None
            else getattr(announcement, "organizer_name", None)
        )
        payment_details = (
            extra.get("payment_details")
            if extra.get("payment_details") is not None
            else getattr(announcement, "payment_details", None)
        )

        message = build_announcement_text(
            title=title,
            game=game,
            player_limit=player_limit,
            signups_count=signups_count,
            confirmed_count=confirmed_count,
            reserve_count=reserve_count,
            entry_fee=parse_optional_decimal(entry_fee_raw),
            organizer_name=organizer_name,
            payment_details=payment_details,
            venue_name=venue_name,
            venue_map_link=venue_map_link,
            body=body,
        )
        published_messages = await self._send_or_edit(
            announcement,
            message,
            reply_markup=build_signup_keyboard(game),
            confirmed_count=confirmed_count,
            player_limit=player_limit,
            reserve_count=reserve_count,
        )
        await self._persist_published_state(announcement, published_messages)

    async def _load_announcements_for_game(self, game_id: UUID) -> list[Any]:
        list_by_game = getattr(self.repo, "list_by_game", None)
        if callable(list_by_game):
            found = await list_by_game(game_id)
            return list(found or [])

        get_by_game_id = getattr(self.repo, "get_by_game_id", None)
        if callable(get_by_game_id):
            single = await get_by_game_id(game_id)
            return [single] if single is not None else []

        return []

    async def _refresh_game_announcements(
        self,
        game_id: UUID,
        *,
        override_payload: dict[str, Any] | None = None,
    ) -> int:
        game = await self.games_repo.get_by_id(game_id)
        if game is None:
            raise NotFoundError("Game not found")

        announcements = await self._load_announcements_for_game(game_id)
        published: list[Any] = []
        for item in announcements:
            status_val = str(getattr(item, "status", "") or "").strip().lower()
            if status_val != "published":
                continue
            messages = self._parse_published_messages(
                getattr(item, "published_messages", None)
            )
            if messages:
                published.append(item)

        if not published:
            logger.info("No published announcements to refresh for game_id=%s", game_id)
            return 0

        venue = (
            await self.venues_repo.get_by_id_in_community(game.community_id, game.venue_id)
            if getattr(game, "venue_id", None) is not None
            else None
        )
        venue_name = (getattr(venue, "name", None) or "").strip() or None if venue else None
        venue_map_link = (getattr(venue, "map_link", None) or "").strip() or None if venue else None

        confirmed_count, reserve_count, signups_count = await self._get_signup_counts(game_id)

        updated = 0
        for announcement in published:
            await self._publish_single_announcement(
                announcement,
                game=game,
                venue_name=venue_name,
                venue_map_link=venue_map_link,
                confirmed_count=confirmed_count,
                reserve_count=reserve_count,
                signups_count=signups_count,
                override_payload=override_payload,
            )
            updated += 1
        return updated

    async def schedule_payment_reminders(
        self,
        *,
        game_id: UUID,
        reminders: list[Any] | None,
    ) -> None:
        if not reminders:
            logger.debug("No payment reminders to schedule for game_id=%s", game_id)
            return
        scheduled_count = 0
        for item in reminders:
            remind_at = getattr(item, "remind_at", None)
            if remind_at is None and isinstance(item, dict):
                remind_at = item.get("remind_at")
            if remind_at is None:
                continue
            if isinstance(remind_at, str):
                remind_at = datetime.fromisoformat(remind_at)
            aware_remind_at = to_utc_aware(remind_at)
            if aware_remind_at is None:
                continue
            await self.enqueue_event(
                event_type="payment.reminder",
                aggregate_type="game",
                aggregate_id=game_id,
                payload={"game_id": str(game_id), "remind_at": aware_remind_at.isoformat()},
                run_at=aware_remind_at,
            )
            scheduled_count += 1
        logger.info("Scheduled %s payment reminders for game_id=%s", scheduled_count, game_id)

    async def enqueue_due_payment_reminders(self, hours_before: int = 24) -> int:
        hours = max(1, int(hours_before))
        logger.info("Checking due payment reminders hours_before=%s", hours)
        rows = (
            await self.session.execute(
                text("""
                    SELECT g.id, g.game_date, g.start_time
                    FROM public.games g
                    WHERE g.status IN ('scheduled', 'open', 'live')
                      AND (g.game_date + g.start_time) <= timezone('utc'::text, now()) + make_interval(hours => :hours)
                      AND (g.game_date + g.start_time) > timezone('utc'::text, now())
                      AND NOT EXISTS (
                          SELECT 1
                          FROM public.outbox_events oe
                          WHERE oe.event_type = 'payment.reminder'
                            AND oe.aggregate_id = CAST(g.id AS text)
                            AND oe.status IN ('pending', 'failed', 'sent')
                      )
                """),
                {"hours": hours},
            )
        ).mappings().all()
        for row in rows:
            await self.enqueue_event(
                event_type="payment.reminder",
                aggregate_type="game",
                aggregate_id=row["id"],
                payload={"game_id": str(row["id"]), "hours_before": hours},
            )
        await self.session.commit()
        logger.info("Enqueued %s due payment reminders", len(rows))
        return len(rows)

    async def process_due_events(self, batch_size: int = 50) -> int:
        if self.bot is None:
            logger.error("Telegram bot is not configured while processing outbox events")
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
        logger.info("Fetched %s due outbox events (batch_size=%s)", len(rows), batch_size)
        processed = 0
        for row in rows:
            try:
                async with self.session.begin_nested():
                    payload = (
                        row["payload"]
                        if isinstance(row["payload"], dict)
                        else json.loads(row["payload"] or "{}")
                    )
                    logger.info(
                        "Processing outbox event id=%s type=%s attempt=%s",
                        row["id"],
                        row["event_type"],
                        int(row["attempts"]) + 1,
                    )
                    if row["event_type"] == "announcement.publish":
                        announcement = await self.repo.get_by_id(UUID(str(payload["announcement_id"])))
                        if announcement is None:
                            raise NotFoundError("Announcement not found")
                        if str(getattr(announcement, "status", "") or "").strip().lower() == "cancelled":
                            await self.session.execute(
                                text(
                                    "UPDATE public.outbox_events SET status = 'cancelled', processed_at = timezone('utc'::text, now()), attempts = attempts + 1, last_error = NULL WHERE id = :id"
                                ),
                                {"id": row["id"]},
                            )
                            processed += 1
                            continue
                        game = await self.games_repo.get_by_id(announcement.game_id)
                        if game is None:
                            raise NotFoundError("Game not found")
                        venue = (
                            await self.venues_repo.get_by_id_in_community(game.community_id, game.venue_id)
                            if game.venue_id is not None
                            else None
                        )
                        venue_name = (getattr(venue, "name", None) or "").strip() or None if venue else None
                        venue_map_link = (getattr(venue, "map_link", None) or "").strip() or None if venue else None

                        confirmed_count, reserve_count, signups_count = await self._get_signup_counts(game.id)
                        await self._publish_single_announcement(
                            announcement,
                            game=game,
                            venue_name=venue_name,
                            venue_map_link=venue_map_link,
                            confirmed_count=confirmed_count,
                            reserve_count=reserve_count,
                            signups_count=signups_count,
                            override_payload=payload,
                        )
                    elif row["event_type"] in _REFRESH_EVENT_TYPES:
                        raw_game_id = payload.get("game_id") or row["aggregate_id"]
                        game_id = UUID(str(raw_game_id))
                        await self._refresh_game_announcements(game_id)
                    elif row["event_type"] == "payment.reminder":
                        game_id = UUID(str(payload["game_id"]))
                        recipients = (
                            await self.session.execute(
                                text("""
                                    SELECT p.telegram_id
                                    FROM public.game_signups gs
                                    JOIN public.players p ON p.id = gs.player_id
                                    WHERE gs.game_id = CAST(:game_id AS uuid)
                                      AND gs.signup_status = 'confirmed'
                                      AND gs.payment_status IN ('unpaid', 'pending', 'rejected')
                                      AND p.telegram_id IS NOT NULL
                                """),
                                {"game_id": str(game_id)},
                            )
                        ).scalars().all()
                        unique_recipients = list(dict.fromkeys(int(value) for value in recipients))
                        logger.info(
                            "Sending payment reminders for game_id=%s to %s recipients",
                            game_id,
                            len(unique_recipients),
                        )
                        for recipient in unique_recipients:
                            await self.bot.send_message(
                                chat_id=recipient,
                                text="Напоминание: подтвердите оплату за ближайшую игру.",
                            )
                        await self.session.execute(
                            text("""
                                UPDATE public.games
                                SET payment_reminders = COALESCE(payment_reminders, '[]'::jsonb) || CAST(:record AS jsonb)
                                WHERE id = CAST(:game_id AS uuid)
                            """),
                            {
                                "game_id": str(game_id),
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
                logger.info("Outbox event id=%s marked as sent", row["id"])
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
                logger.warning(
                    "Failed outbox event id=%s type=%s: %s",
                    row["id"],
                    row["event_type"],
                    exc,
                    exc_info=True,
                )
        await self.session.commit()
        logger.info("Finished processing outbox events: processed=%s/%s", processed, len(rows))
        return processed
