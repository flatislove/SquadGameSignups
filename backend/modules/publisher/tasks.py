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


async def _publish_single_scheduled_game(db, game: dict[str, Any], scheduled_status: str) -> None:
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
                    await _publish_single_scheduled_game(db, game, scheduled_status)
        except Exception as exc:
            if "22P02" in str(exc) and "game_status" in str(exc):
                logger.warning(
                    "Invalid game_status '%s' in DB enum; add value to game_status or check schema: %s",
                    scheduled_status,
                    exc,
                )
                return
            logger.exception("Error while executing scheduled games publisher tick")