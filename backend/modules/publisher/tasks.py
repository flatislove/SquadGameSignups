from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
from typing import Any

from backend.core.config import settings
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway

logger = logging.getLogger(__name__)

_publish_lock = asyncio.Lock()


def _get_scheduled_status() -> str:
    configured = getattr(settings, "SCHEDULED_GAME_STATUS", None) or getattr(
        settings, "scheduled_game_status", None
    )
    value = str(configured or "scheduled").strip()
    return value or "scheduled"


def _parse_publish_datetime(raw_value: Any) -> datetime | None:
    if raw_value is None:
        return None
    if isinstance(raw_value, datetime):
        dt = raw_value
    else:
        s = str(raw_value).strip()
        if not s or s.lower() in ("now", "immediate", "none", "null"):
            return None
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(s)
        except ValueError:
            return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _is_due_for_publication(game: dict[str, Any], now_utc: datetime) -> bool:
    for field in ("publish_at", "scheduled_at", "publish_time"):
        parsed = _parse_publish_datetime(game.get(field))
        if parsed is not None:
            return parsed <= now_utc
    return True


async def _load_venue_meta(db, venue_id: Any) -> tuple[str, str]:
    if not venue_id:
        return "", ""
    try:
        res = await asyncio.to_thread(
            lambda: db.table("venues")
            .select("name, map_link")
            .eq("id", venue_id)
            .execute()
        )
        if res.data:
            row = res.data[0]
            return str(row.get("name") or ""), str(row.get("map_link") or "")
    except Exception as exc:
        logger.warning("Failed to fetch venue %s for scheduled game: %s", venue_id, exc)
    return "", ""


async def check_and_send_payment_reminders() -> None:
    """Background task to check unpaid signups and send payment reminders in chat at specified times."""
    if not getattr(telegram_gateway, "_bot", None):
        return

    try:
        db = get_db()
        now_utc = datetime.now(timezone.utc)
        now_local = now_utc.astimezone()
        current_date_str = now_local.strftime("%Y-%m-%d")
        current_time_str = now_local.strftime("%H:%M")

        res = await asyncio.to_thread(
            lambda: db.table("games")
            .select("id, chat_id, date, start_time, status, payment_reminders")
            .in_("status", ["open", "live"])
            .execute()
        )
        games = res.data or []

        for game in games:
            reminders = game.get("payment_reminders")
            if not reminders or not isinstance(reminders, list):
                continue

            matched_time = None
            for rem in reminders:
                clean_rem = str(rem).strip()
                if clean_rem == current_time_str:
                    matched_time = clean_rem
                    break

            if not matched_time:
                continue

            game_id = str(game["id"])
            chat_id = game.get("chat_id")
            if not chat_id:
                continue

            sent_key = f"reminder_{current_date_str}_{matched_time}"
            ann_res = await asyncio.to_thread(
                lambda: db.table("announcements")
                .select("published_messages")
                .eq("game_id", game_id)
                .execute()
            )
            published_msgs = ann_res.data[0].get("published_messages", []) if ann_res.data else []
            if sent_key in published_msgs:
                continue

            signups_res = await asyncio.to_thread(
                lambda: db.table("signups")
                .select("player_id, telegram_id, user_id, payment_status, signup_status")
                .eq("game_id", game_id)
                .execute()
            )
            signups = signups_res.data or []

            unpaid_players = []
            for s in signups:
                status_val = str(s.get("signup_status") or s.get("status") or "confirmed").lower()
                if status_val in ("cancelled", "reserve_cancelled"):
                    continue
                pay_st = str(s.get("payment_status") or "unpaid").lower()
                if pay_st != "approved":
                    pid = s.get("player_id")
                    name = "Игрок"
                    username = None
                    if pid:
                        p_res = await asyncio.to_thread(
                            lambda: db.table("players").select("name, username, first_name, last_name").eq("id", pid).execute()
                        )
                        if p_res.data:
                            p_row = p_res.data[0]
                            name = p_row.get("name") or p_row.get("first_name") or "Игрок"
                            username = p_row.get("username")

                    unpaid_players.append({"name": name, "username": username})

            if not unpaid_players:
                continue

            lines = [
                "⏰ <b>Напоминание об оплате игры!</b>",
                f"Дата: {game.get('date')} {game.get('start_time', '')}",
                "",
                "У следующих участников оплата ещё не подтверждена:"
            ]
            for p in unpaid_players:
                uname = f" (@{p['username']})" if p.get('username') else ""
                lines.append(f"• {p['name']}{uname}")

            lines.append("")
            lines.append("Пожалуйста, подтвердите оплату или отправьте чек.")

            msg_text = "\n".join(lines)
            sent_msg = await telegram_gateway._bot.send_message(
                chat_id=int(chat_id),
                text=msg_text,
                parse_mode="HTML"
            )

            if sent_msg:
                new_published = published_msgs + [sent_key] if isinstance(published_msgs, list) else [sent_key]
                if ann_res.data:
                    await asyncio.to_thread(
                        lambda: db.table("announcements")
                        .update({"published_messages": new_published})
                        .eq("game_id", game_id)
                        .execute()
                    )
                logger.info("Sent payment reminder for game %s at time %s to chat %s", game_id, matched_time, chat_id)

    except Exception as exc:
        logger.exception("Error while executing check_and_send_payment_reminders: %s", exc)