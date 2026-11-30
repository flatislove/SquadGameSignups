from __future__ import annotations

import asyncio
import logging
from typing import Any

from backend.core.auth import is_superuser, verify_chat_admin
from backend.core.config import settings
from backend.core.db import get_db

logger = logging.getLogger(__name__)

_tg_names_cache: dict[int, str] = {}
_background_tasks: set[asyncio.Task] = set()

MAX_BG_NAME_FETCH = 10
_TG_NAMES_CACHE_MAX_SIZE = 4096
_LOCKED_ANNOUNCEMENT_STATUSES = frozenset({"closed", "cancelled"})


def _safe_int(value: Any, default: int | None = None) -> int | None:
    if value is None or isinstance(value, bool):
        return default
    if isinstance(value, int):
        return value
    try:
        raw = str(value).strip()
        if not raw:
            return default
        return int(raw)
    except (ValueError, TypeError):
        return default


def _get_telegram_gateway():
    from backend.core.telegram_gateway import telegram_gateway

    return telegram_gateway


async def run_db(fn):
    """Runs synchronous Supabase client calls in a worker thread."""
    return await asyncio.to_thread(fn)


def schedule_background(coro) -> None:
    task = asyncio.create_task(coro)
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)


def game_chat_id(game: dict) -> int | None:
    raw = game.get("chat_id") if game.get("chat_id") is not None else game.get("group_id")
    return _safe_int(raw, default=None)


def game_player_limit(game: dict) -> int:
    raw = game.get("player_limit") if game.get("player_limit") is not None else game.get("max_players")
    val = _safe_int(raw, default=0)
    return val if val is not None and val > 0 else 0


def game_announcement_message_id(game: dict) -> int | None:
    raw = (
        game.get("announcement_message_id")
        if game.get("announcement_message_id") is not None
        else game.get("message_id")
    )
    return _safe_int(raw, default=None)


def normalize_signup_status(raw_status: str | None) -> str:
    val = (raw_status or "").strip().lower()
    if val in ("confirmed", "main"):
        return "confirmed"
    if val in ("reserve", "cancelled"):
        return val
    return "confirmed"


def to_legacy_signup_status(signup_status: str | None) -> str:
    normalized = normalize_signup_status(signup_status)
    return "main" if normalized == "confirmed" else normalized


def format_tg_user_name(chat_or_user) -> str | None:
    if not chat_or_user:
        return None
    full_name = " ".join(
        p for p in [getattr(chat_or_user, "first_name", None), getattr(chat_or_user, "last_name", None)] if p
    ).strip()
    if full_name:
        return full_name
    username = getattr(chat_or_user, "username", None)
    if username:
        return f"@{username}"
    title = getattr(chat_or_user, "title", None)
    return title or None


def cache_tg_name(user_id: int | None, name: str | None) -> None:
    uid = _safe_int(user_id, default=None)
    if uid is None or not name:
        return
    clean_name = str(name).strip()
    if not clean_name:
        return
    if uid not in _tg_names_cache and len(_tg_names_cache) >= _TG_NAMES_CACHE_MAX_SIZE:
        oldest_key = next(iter(_tg_names_cache))
        _tg_names_cache.pop(oldest_key, None)
    _tg_names_cache[uid] = clean_name


async def _fetch_missing_tg_names_in_bg(user_ids: list[int]) -> None:
    gateway = _get_telegram_gateway()
    bot = getattr(gateway, "_bot", None)
    if not bot:
        return
    for raw_uid in user_ids:
        uid = _safe_int(raw_uid, default=None)
        if uid is None or uid in _tg_names_cache:
            continue
        try:
            tg_chat = await bot.get_chat(uid)
            name = format_tg_user_name(tg_chat)
            if name:
                cache_tg_name(uid, name)
        except Exception as e:
            logger.debug("Could not fetch Telegram name for user_id=%s: %s", uid, e)


async def find_player_by_telegram(db, tg_user_id: int, chat_id: int | None) -> dict | None:
    uid = _safe_int(tg_user_id, default=None)
    if uid is None:
        return None
    cid = _safe_int(chat_id, default=None)
    try:
        if cid is not None:
            res = await run_db(
                lambda: db.table("players")
                .select("*")
                .eq("telegram_id", uid)
                .eq("chat_id", cid)
                .execute()
            )
            if res.data:
                return res.data[0]
        res_any = await run_db(
            lambda: db.table("players").select("*").eq("telegram_id", uid).execute()
        )
        if res_any.data:
            return res_any.data[0]
    except Exception as e:
        logger.warning("Failed to find player by telegram_id=%s: %s", uid, e)
    return None


async def enrich_signups(db, game_id: str, signups: list[dict]) -> list[dict]:
    player_ids = list({str(s["player_id"]) for s in signups if s.get("player_id")})
    players_by_id: dict[str, dict] = {}

    try:
        if player_ids:
            p_res = await run_db(lambda: db.table("players").select("*").in_("id", player_ids).execute())
            for p in (p_res.data or []):
                players_by_id[str(p["id"])] = p
    except Exception as e:
        logger.warning("Failed to load players for game %s: %s", game_id, e)

    missing_tg_ids: list[int] = []

    for s in signups:
        normalized_status = normalize_signup_status(s.get("signup_status") or s.get("status"))
        s["signup_status"] = normalized_status
        s["status"] = to_legacy_signup_status(normalized_status)

        payment_status = str(
            s.get("payment_status") or ("approved" if s.get("is_paid") else "unpaid")
        ).strip().lower()
        s["payment_status"] = payment_status
        s["is_paid"] = payment_status == "approved"

        pid = str(s["player_id"]) if s.get("player_id") else None
        player_rec = players_by_id.get(pid) if pid else None

        if player_rec:
            s["user_name"] = player_rec.get("name") or "Участник"
            s["gender"] = player_rec.get("gender")
            s["telegram_id"] = player_rec.get("telegram_id")
            s["telegram_username"] = player_rec.get("telegram_username")
            tg_uid = _safe_int(player_rec.get("telegram_id"), default=None)
            if tg_uid is not None:
                s["user_id"] = tg_uid
        else:
            s["user_name"] = "Участник"

        uid = _safe_int(s.get("telegram_id") if s.get("telegram_id") is not None else s.get("user_id"), default=None)
        if s["user_name"] == "Участник" and uid is not None and uid > 0:
            cached = _tg_names_cache.get(uid)
            if cached:
                s["user_name"] = cached
            else:
                missing_tg_ids.append(uid)

    if missing_tg_ids:
        schedule_background(_fetch_missing_tg_names_in_bg(missing_tg_ids[:MAX_BG_NAME_FETCH]))

    return signups


async def check_game_admin(game: dict, user_id: int | None) -> bool:
    uid = _safe_int(user_id, default=None)
    if is_superuser(uid):
        return True
    chat_id = game_chat_id(game)
    gateway = _get_telegram_gateway()
    bot = getattr(gateway, "_bot", None)
    if not chat_id or uid is None or not bot:
        return False
    try:
        return bool(await verify_chat_admin(bot, chat_id, uid))
    except Exception as e:
        logger.warning("Failed to check admin rights for user %s in chat %s: %s", uid, chat_id, e)
        return False


async def sync_announcement_message(game_id: str) -> None:
    db = get_db()
    try:
        game_res = await run_db(lambda: db.table("games").select("*").eq("id", game_id).execute())
        if not game_res.data:
            return
        game = game_res.data[0]
        game_status = str(game.get("status") or "").strip().lower()
        if game_status in _LOCKED_ANNOUNCEMENT_STATUSES:
            return

        chat_id = game_chat_id(game)
        message_id = game_announcement_message_id(game)
        if not chat_id or not message_id:
            return

        signups_res = await run_db(
            lambda: db.table("signups").select("signup_status").eq("game_id", game_id).execute()
        )
        rows = signups_res.data or []
        main_count = 0
        reserve_count = 0
        for r in rows:
            st = normalize_signup_status(r.get("signup_status"))
            if st == "confirmed":
                main_count += 1
            elif st == "reserve":
                reserve_count += 1

        gateway = _get_telegram_gateway()
        await gateway.update_game_announcement(
            chat_id=chat_id,
            message_id=message_id,
            game_id=str(game_id),
            game_data=game,
            bot_username=settings.BOT_USERNAME,
            main_count=main_count,
            reserve_count=reserve_count,
        )
    except Exception as e:
        logger.warning("Failed to sync announcement message for game %s: %s", game_id, e)