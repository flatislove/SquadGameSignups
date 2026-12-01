from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from html import escape
import logging
from typing import Any

from backend.core.config import settings
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway

logger = logging.getLogger(__name__)

_publish_lock = asyncio.Lock()
_reminders_lock = asyncio.Lock()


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


def _normalize_reminder_item(rem: Any, default_date_str: str) -> tuple[str, str] | None:
    if isinstance(rem, dict):
        raw_time = str(rem.get("time") or "").strip()
        raw_date = str(rem.get("date") or "").strip()
        if not raw_time:
            return None
        clean_time = raw_time[:5]
        clean_date = raw_date[:10] if raw_date else default_date_str
        return clean_date, clean_time

    raw_str = str(rem or "").strip()
    if not raw_str:
        return None
    if "T" in raw_str or " " in raw_str:
        parts = raw_str.replace("T", " ").split(" ")
        if len(parts) == 2:
            return parts[0][:10], parts[1][:5]
    return default_date_str, raw_str[:5]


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


async def _sync_announcement_published(
    db,
    game_id: str,
    chat_id: int,
    reminders: Any,
    now_iso: str,
) -> None:
    payload: dict[str, Any] = {
        "game_id": game_id,
        "chat_id": chat_id,
        "target_chat_ids": [chat_id],
        "status": "published",
        "publish_mode": "scheduled",
        "publish_at": now_iso,
    }
    if isinstance(reminders, list):
        payload["payment_reminders"] = reminders

    await asyncio.to_thread(
        lambda: db.table("announcements")
        .upsert(payload, on_conflict="game_id")
        .execute()
    )


async def _publish_single_scheduled_game(
    db,
    game: dict[str, Any],
    scheduled_status: str,
    now_utc: datetime,
) -> None:
    game_id = str(game["id"])
    chat_id = game.get("chat_id")
    if chat_id is None:
        logger.warning("Scheduled game %s has no chat_id, skipping", game_id)
        return

    if not getattr(telegram_gateway, "_bot", None):
        logger.debug("Telegram bot not ready; keeping scheduled game %s in queue", game_id)
        return

    venue_name, map_link = await _load_venue_meta(db, game.get("venue_id"))
    announcement_payload = {
        **game,
        "venue_name": game.get("venue_name") or venue_name,
        "map_link": game.get("map_link") or map_link,
    }

    msg_id = await telegram_gateway.send_game_announcement(
        chat_id=int(chat_id),
        game_id=game_id,
        game_data=announcement_payload,
        bot_username=settings.clean_bot_username,
    )
    if not msg_id:
        logger.warning("Scheduled game %s publish failed; will retry on next tick", game_id)
        return

    update_payload: dict[str, Any] = {
        "status": "open",
        "announcement_message_id": msg_id,
    }
    await asyncio.to_thread(
        lambda: db.table("games")
        .update(update_payload)
        .eq("id", game_id)
        .eq("status", scheduled_status)
        .execute()
    )
    await _sync_announcement_published(
        db=db,
        game_id=game_id,
        chat_id=int(chat_id),
        reminders=game.get("payment_reminders"),
        now_iso=now_utc.isoformat(),
    )
    logger.info("Published scheduled game %s (message_id=%s)", game_id, msg_id)


async def publish_scheduled_games() -> None:
    """Background task to check and publish due scheduled games."""
    if _publish_lock.locked():
        logger.debug("Scheduled games publisher tick skipped: previous tick is still running")
        return

    async with _publish_lock:
        scheduled_status = _get_scheduled_status()
        try:
            db = get_db()
            now_utc = datetime.now(timezone.utc)
            res = await asyncio.to_thread(
                lambda: db.table("games")
                .select("*")
                .eq("status", scheduled_status)
                .execute()
            )
            scheduled_games = res.data or []
            for game in scheduled_games:
                if _is_due_for_publication(game, now_utc):
                    await _publish_single_scheduled_game(db, game, scheduled_status, now_utc)
        except Exception as exc:
            if "22P02" in str(exc) and "game_status" in str(exc):
                logger.warning(
                    "Invalid game_status '%s' in DB enum; add value to game_status or check schema: %s",
                    scheduled_status,
                    exc,
                )
                return
            logger.exception("Error while executing scheduled games publisher tick")


async def _mark_reminder_sent(
    db,
    game_id: str,
    chat_id: int,
    published_msgs: list[str],
    sent_key: str,
) -> None:
    new_published = list(dict.fromkeys([*published_msgs, sent_key]))
    ann_res = await asyncio.to_thread(
        lambda: db.table("announcements")
        .select("id")
        .eq("game_id", game_id)
        .execute()
    )
    if ann_res.data:
        await asyncio.to_thread(
            lambda: db.table("announcements")
            .update({"published_messages": new_published})
            .eq("game_id", game_id)
            .execute()
        )
    else:
        await asyncio.to_thread(
            lambda: db.table("announcements")
            .insert({
                "game_id": game_id,
                "chat_id": chat_id,
                "target_chat_ids": [chat_id],
                "status": "published",
                "publish_mode": "immediate",
                "published_messages": new_published,
            })
            .execute()
        )


async def check_and_send_payment_reminders() -> None:
    """Background task to check unpaid signups and send payment reminders in chat at specified UTC date & time."""
    if not getattr(telegram_gateway, "_bot", None):
        return

    if _reminders_lock.locked():
        return

    async with _reminders_lock:
        try:
            db = get_db()
            now_utc = datetime.now(timezone.utc)
            current_date_str = now_utc.strftime("%Y-%m-%d")
            current_time_str = now_utc.strftime("%H:%M")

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

                default_date_str = str(game.get("date") or current_date_str)[:10]
                matched_date = None
                matched_time = None

                for rem in reminders:
                    parsed = _normalize_reminder_item(rem, default_date_str)
                    if not parsed:
                        continue
                    rem_date, rem_time = parsed
                    if rem_date == current_date_str and rem_time == current_time_str:
                        matched_date = rem_date
                        matched_time = rem_time
                        break

                if not matched_date or not matched_time:
                    continue

                game_id = str(game["id"])
                chat_id = game.get("chat_id")
                if not chat_id:
                    continue

                sent_key = f"reminder_{matched_date}_{matched_time}"
                ann_res = await asyncio.to_thread(
                    lambda: db.table("announcements")
                    .select("published_messages")
                    .eq("game_id", game_id)
                    .execute()
                )
                published_msgs = (
                    ann_res.data[0].get("published_messages") or []
                    if ann_res.data and isinstance(ann_res.data[0].get("published_messages"), list)
                    else []
                )
                if sent_key in published_msgs:
                    continue

                signups_res = await asyncio.to_thread(
                    lambda: db.table("signups")
                    .select("player_id, payment_status, signup_status")
                    .eq("game_id", game_id)
                    .execute()
                )
                signups = signups_res.data or []

                unpaid_signups = []
                player_ids = []
                for s in signups:
                    status_val = str(s.get("signup_status") or "confirmed").lower()
                    if status_val in ("cancelled", "reserve_cancelled"):
                        continue
                    pay_st = str(s.get("payment_status") or "unpaid").lower()
                    if pay_st != "approved":
                        unpaid_signups.append(s)
                        if s.get("player_id"):
                            player_ids.append(s["player_id"])

                if not unpaid_signups:
                    await _mark_reminder_sent(db, game_id, int(chat_id), published_msgs, sent_key)
                    continue

                players_map: dict[str, dict[str, Any]] = {}
                if player_ids:
                    unique_ids = list(dict.fromkeys(player_ids))
                    p_res = await asyncio.to_thread(
                        lambda: db.table("players")
                        .select("id, name, telegram_username")
                        .in_("id", unique_ids)
                        .execute()
                    )
                    for p_row in p_res.data or []:
                        players_map[str(p_row["id"])] = p_row

                unpaid_players = []
                for s in unpaid_signups:
                    p_row = players_map.get(str(s.get("player_id") or ""), {})
                    name = str(p_row.get("name") or "Игрок")
                    username = str(p_row.get("telegram_username") or "").strip().lstrip("@")
                    unpaid_players.append({"name": name, "username": username})

                lines = [
                    "⏰ <b>Напоминание об оплате игры!</b>",
                    f"Дата: {escape(str(game.get('date') or ''))} {escape(str(game.get('start_time') or ''))}".rstrip(),
                    "",
                    "У следующих участников оплата ещё не подтверждена:",
                ]
                for p in unpaid_players:
                    uname = f" (@{escape(p['username'])})" if p.get("username") else ""
                    lines.append(f"• {escape(p['name'])}{uname}")

                lines.append("")
                lines.append("Пожалуйста, подтвердите оплату или отправьте чек.")

                msg_text = "\n".join(lines)
                sent_msg = await telegram_gateway._bot.send_message(
                    chat_id=int(chat_id),
                    text=msg_text,
                    parse_mode="HTML",
                )

                if sent_msg:
                    await _mark_reminder_sent(db, game_id, int(chat_id), published_msgs, sent_key)
                    logger.info(
                        "Sent payment reminder for game %s at %s %s UTC to chat %s",
                        game_id,
                        matched_date,
                        matched_time,
                        chat_id,
                    )

        except Exception as exc:
            logger.exception("Error while executing check_and_send_payment_reminders: %s", exc)