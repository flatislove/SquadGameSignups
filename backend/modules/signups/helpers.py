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


def _safe_str(value: Any) -> str | None:
    if value is None:
        return None
    cleaned = str(value).strip()
    return cleaned if cleaned else None


def resolve_player_identity_key(record: dict[str, Any] | None) -> str | None:
    if not isinstance(record, dict):
        return None
    for field in ("identity_key", "player_id", "id", "telegram_id", "user_id"):
        val = _safe_str(record.get(field))
        if val is not None:
            return val
    return None


def resolve_player_display_name(
    player_rec: dict[str, Any] | None = None,
    signup_rec: dict[str, Any] | None = None,
    cached_name: str | None = None,
) -> str:
    p = player_rec if isinstance(player_rec, dict) else {}
    s = signup_rec if isinstance(signup_rec, dict) else {}

    for candidate in (
        p.get("name"),
        p.get("full_name"),
        p.get("display_name"),
        s.get("user_name"),
        s.get("player_name"),
        s.get("name"),
    ):
        cleaned = _safe_str(candidate)
        if cleaned and cleaned != "Участник":
            return cleaned

    for uname in (
        p.get("telegram_username"),
        p.get("username"),
        s.get("telegram_username"),
        s.get("username"),
    ):
        cleaned_u = _safe_str(uname)
        if cleaned_u:
            return cleaned_u if cleaned_u.startswith("@") else f"@{cleaned_u}"

    cleaned_cached = _safe_str(cached_name)
    if cleaned_cached:
        return cleaned_cached

    tg_uid = _safe_int(
        p.get("telegram_id")
        if p.get("telegram_id") is not None
        else (s.get("telegram_id") if s.get("telegram_id") is not None else s.get("user_id")),
        default=None,
    )
    if tg_uid is not None and tg_uid > 0:
        return f"Игрок #{tg_uid}"

    fallback_key = _safe_str(s.get("player_id")) or resolve_player_identity_key(p) or _safe_str(s.get("id"))
    if fallback_key:
        return f"Участник ({fallback_key[:8]})"
    return "Участник"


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
                .limit(1)
                .execute()
            )
            if res.data:
                return res.data[0]
        res_any = await run_db(
            lambda: db.table("players").select("*").eq("telegram_id", uid).limit(1).execute()
        )
        if res_any.data:
            return res_any.data[0]
    except Exception as e:
        logger.warning("Failed to find player by telegram_id=%s: %s", uid, e)
    return None


async def enrich_signups(db, game_id: str, signups: list[dict]) -> list[dict]:
    player_ids: list[str] = []
    tg_ids: list[int] = []

    for s in signups:
        pid = _safe_str(s.get("player_id"))
        if pid and pid not in player_ids:
            player_ids.append(pid)
        tg_uid = _safe_int(
            s.get("telegram_id") if s.get("telegram_id") is not None else s.get("user_id"),
            default=None,
        )
        if tg_uid is not None and tg_uid > 0 and tg_uid not in tg_ids:
            tg_ids.append(tg_uid)

    players_by_id: dict[str, dict] = {}
    players_by_tg_id: dict[int, dict] = {}

    try:
        if player_ids:
            p_res = await run_db(lambda: db.table("players").select("*").in_("id", player_ids).execute())
            for p in (p_res.data or []):
                p_key = _safe_str(p.get("id"))
                if p_key:
                    players_by_id[p_key] = p
                p_tg = _safe_int(p.get("telegram_id"), default=None)
                if p_tg is not None and p_tg > 0:
                    players_by_tg_id[p_tg] = p

        unmatched_tg_ids = [uid for uid in tg_ids if uid not in players_by_tg_id]
        if unmatched_tg_ids:
            tg_res = await run_db(
                lambda: db.table("players").select("*").in_("telegram_id", unmatched_tg_ids).execute()
            )
            for p in (tg_res.data or []):
                p_tg = _safe_int(p.get("telegram_id"), default=None)
                if p_tg is not None and p_tg > 0:
                    players_by_tg_id.setdefault(p_tg, p)
                p_key = _safe_str(p.get("id"))
                if p_key:
                    players_by_id.setdefault(p_key, p)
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

        pid = _safe_str(s.get("player_id"))
        raw_tg_uid = _safe_int(
            s.get("telegram_id") if s.get("telegram_id") is not None else s.get("user_id"),
            default=None,
        )

        player_rec = None
        if pid and pid in players_by_id:
            player_rec = players_by_id[pid]
        elif raw_tg_uid is not None and raw_tg_uid in players_by_tg_id:
            player_rec = players_by_tg_id[raw_tg_uid]

        identity_key = resolve_player_identity_key(
            {
                "player_id": pid,
                "id": player_rec.get("id") if player_rec else None,
                "telegram_id": (player_rec.get("telegram_id") if player_rec else None) or raw_tg_uid,
                "user_id": s.get("user_id"),
            }
        )
        if identity_key:
            s.setdefault("identity_key", identity_key)
            if not pid:
                s["player_id"] = identity_key

        if player_rec:
            s["gender"] = player_rec.get("gender") if player_rec.get("gender") is not None else s.get("gender")
            resolved_tg = _safe_int(player_rec.get("telegram_id"), default=raw_tg_uid)
            s["telegram_id"] = resolved_tg
            s["telegram_username"] = player_rec.get("telegram_username") or s.get("telegram_username")
            if resolved_tg is not None and resolved_tg > 0:
                s["user_id"] = resolved_tg

        uid = _safe_int(
            s.get("telegram_id") if s.get("telegram_id") is not None else s.get("user_id"),
            default=None,
        )
        cached = _tg_names_cache.get(uid) if uid is not None and uid > 0 else None
        s["user_name"] = resolve_player_display_name(
            player_rec=player_rec,
            signup_rec=s,
            cached_name=cached,
        )

        has_explicit_name = bool(
            (player_rec and (_safe_str(player_rec.get("name")) or _safe_str(player_rec.get("telegram_username"))))
            or _safe_str(s.get("user_name"))
            or cached
        )
        if not has_explicit_name and uid is not None and uid > 0 and uid not in missing_tg_ids:
            missing_tg_ids.append(uid)

    if missing_tg_ids:
        schedule_background(_fetch_missing_tg_names_in_bg(missing_tg_ids[:MAX_BG_NAME_FETCH]))

    return signups


async def check_game_admin(game: dict, user_id: int | None) -> bool:
    uid = _safe_int(user_id, default=None)
    if is_superuser(uid):
        return True
    chat_id = game_chat_id(game)
    if not chat_id or uid is None:
        return False

    try:
        db = get_db()
        role_res = await run_db(
            lambda: db.table("chat_user_roles")
            .select("role")
            .eq("chat_id", chat_id)
            .eq("user_id", uid)
            .limit(1)
            .execute()
        )
        if role_res.data:
            role_val = str(role_res.data[0].get("role") or "").strip().lower()
            if role_val in ("owner", "admin"):
                return True
    except Exception as e:
        logger.debug("Failed to check DB role for user %s in chat %s: %s", uid, chat_id, e)

    gateway = _get_telegram_gateway()
    bot = getattr(gateway, "_bot", None)
    if not bot:
        return False
    try:
        return bool(await verify_chat_admin(bot, chat_id, uid))
    except Exception as e:
        logger.warning("Failed to check admin rights for user %s in chat %s: %s", uid, chat_id, e)
        return False


async def _hydrate_announcement_game_data(db, game: dict[str, Any]) -> dict[str, Any]:
    hydrated = dict(game)
    venue_id = hydrated.get("venue_id")
    if venue_id and not _safe_str(hydrated.get("venue_name")):
        try:
            v_res = await run_db(
                lambda: db.table("venues")
                .select("name, map_link")
                .eq("id", venue_id)
                .limit(1)
                .execute()
            )
            if v_res.data:
                v_row = v_res.data[0]
                if _safe_str(v_row.get("name")):
                    hydrated["venue_name"] = v_row["name"]
                if not _safe_str(hydrated.get("map_link")) and _safe_str(v_row.get("map_link")):
                    hydrated["map_link"] = v_row["map_link"]
        except Exception as e:
            logger.debug("Failed to hydrate venue %s for announcement: %s", venue_id, e)
    return hydrated


async def sync_announcement_message(game_id: str) -> None:
    db = get_db()
    try:
        game_res = await run_db(lambda: db.table("games").select("*").eq("id", game_id).limit(1).execute())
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

        game_data = await _hydrate_announcement_game_data(db, game)
        gateway = _get_telegram_gateway()
        await gateway.sync_announcement_message(
            chat_id=chat_id,
            message_id=message_id,
            game_id=str(game_id),
            game_data=game_data,
            bot_username=settings.clean_bot_username or settings.BOT_USERNAME,
            main_count=main_count,
            reserve_count=reserve_count,
        )
    except Exception as e:
        logger.warning("Failed to sync announcement message for game %s: %s", game_id, e)