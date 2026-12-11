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
                "payload": json.dumps(payload),
                "run_at": utc_run_at,
            },
        )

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
        logger.info("Checking due payment reminders hours_before=%s", hours_before)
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
            await self.enqueue_event(
                event_type="payment.reminder",
                aggregate_type="game",
                aggregate_id=row["id"],
                payload={"game_id": str(row["id"]), "hours_before": max(1, int(hours_before))},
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
                    if announcement is None or announcement.status == "cancelled":
                        raise NotFoundError("Announcement not found")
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

                    if self._count_signup_breakdown is not None:
                        confirmed_count, reserve_count = await self._count_signup_breakdown(game.id)
                        signups_count = confirmed_count + reserve_count
                    else:
                        signups_count = await self._count_active_signups(game.id)
                        confirmed_count = signups_count
                        reserve_count = 0

                    player_limit_raw = payload.get("player_limit")
                    player_limit = int(player_limit_raw) if player_limit_raw is not None else None

                    message = build_announcement_text(
                        title=str(payload.get("title") or game.title or ""),
                        game=game,
                        player_limit=player_limit,
                        signups_count=signups_count,
                        entry_fee=parse_optional_decimal(payload.get("entry_fee")),
                        organizer_name=payload.get("organizer_name"),
                        payment_details=payload.get("payment_details"),
                        venue_name=venue_name,
                        venue_map_link=venue_map_link,
                        body=str(payload.get("body") or ""),
                    )
                    announcement.published_messages = await self._send_or_edit(
                        announcement,
                        message,
                        reply_markup=build_signup_keyboard(game),
                        confirmed_count=confirmed_count,
                        player_limit=player_limit,
                        reserve_count=reserve_count,
                    )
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
