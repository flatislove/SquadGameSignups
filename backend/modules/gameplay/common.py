from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import HTTPException, status

from backend.core.auth import is_superuser, verify_chat_admin
from backend.core.permissions import resolve_access_context
from backend.core.telegram_gateway import telegram_gateway

logger = logging.getLogger(__name__)

VALID_MATCH_STATUSES = ("pending", "scheduled", "live", "finished")
LOCKED_GAME_STATUSES = ("closed", "cancelled")
DEFAULT_ACTION_POINTS = 1.0

# Реестр активных замен в рамках партии: match_id -> list[dict]
ACTIVE_MATCH_SUBSTITUTIONS: dict[str, list[dict[str, Any]]] = {}


def clear_match_substitutions(match_id: str | None = None) -> None:
    if match_id is None:
        ACTIVE_MATCH_SUBSTITUTIONS.clear()
        return
    ACTIVE_MATCH_SUBSTITUTIONS.pop(str(match_id), None)


async def _db(fn):
    return await asyncio.to_thread(fn)


def _parse_int_or_none(raw: Any) -> int | None:
    if raw is None or isinstance(raw, bool):
        return None
    try:
        return int(str(raw).strip())
    except (TypeError, ValueError):
        return None


def _game_chat_id(game: dict[str, Any]) -> int | None:
    raw = game.get("chat_id") if game.get("chat_id") is not None else game.get("group_id")
    return _parse_int_or_none(raw)


async def _get_game_record(db, game_id: str) -> dict[str, Any] | None:
    try:
        game_res = await _db(
            lambda: db.table("games")
            .select("id, chat_id, status, is_editing_closed")
            .eq("id", game_id)
            .execute()
        )
    except Exception as exc:
        err_text = str(exc).lower()
        if "is_editing_closed" not in err_text and "42703" not in err_text and "column" not in err_text:
            raise
        game_res = await _db(
            lambda: db.table("games").select("id, chat_id, status").eq("id", game_id).execute()
        )
    if not game_res.data:
        return None
    return game_res.data[0]


async def _get_game_chat_id(db, game_id: str) -> int | None:
    game = await _get_game_record(db, game_id)
    if not game:
        return None
    return _game_chat_id(game)


async def _check_chat_admin(chat_id: int | None, user_id: int | None) -> bool:
    uid = _parse_int_or_none(user_id)
    cid = _parse_int_or_none(chat_id)
    if is_superuser(uid):
        return True
    if uid is not None:
        try:
            ctx = await resolve_access_context(user_id=uid, chat_id=cid)
            if ctx.is_admin:
                return True
        except Exception as exc:
            logger.debug("resolve_access_context admin check fallback for user %s: %s", uid, exc)
    bot = getattr(telegram_gateway, "_bot", None)
    if not cid or uid is None or not bot:
        return False
    try:
        return bool(await verify_chat_admin(bot, cid, uid))
    except Exception as e:
        logger.warning("Failed to check admin rights for user %s in chat %s: %s", uid, cid, e)
        return False


async def _check_game_stats_access(game: dict[str, Any], user_id: int | None) -> bool:
    uid = _parse_int_or_none(user_id)
    if uid is None:
        return False
    if is_superuser(uid):
        return True
    game_id = str(game.get("id") or "")
    chat_id = _game_chat_id(game)
    try:
        ctx = await resolve_access_context(
            user_id=uid,
            game_id=game_id or None,
            chat_id=chat_id,
        )
        if ctx.is_stats:
            return True
    except Exception as exc:
        logger.debug("resolve_access_context stats check fallback for user %s: %s", uid, exc)
    return await _check_chat_admin(chat_id, uid)


async def _check_game_admin_by_id(db, game_id: str, user_id: int | None) -> bool:
    uid = _parse_int_or_none(user_id)
    if is_superuser(uid):
        return True
    chat_id = await _get_game_chat_id(db, game_id)
    return await _check_chat_admin(chat_id, uid)


async def _ensure_game_writable(
    db,
    game_id: str,
    user_id: int | None,
    allow_closed_edit: bool = False,
) -> dict[str, Any]:
    game = await _get_game_record(db, game_id)
    if not game:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Game not found")

    if not await _check_game_stats_access(game, user_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для ведения матча или статистики",
        )

    game_status = str(game.get("status") or "").strip().lower()
    if game_status == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cancelled game cannot be modified",
        )
    can_edit_closed = bool(allow_closed_edit or game.get("is_editing_closed"))
    if game_status == "closed" and not can_edit_closed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Game is closed; use closed-day edit mode to modify records",
        )
    return game


def _resolve_set_credit_player(
    starter_player_id: str,
    substitute_player_id: str,
    played_full_set: bool,
) -> str:
    sub_id = str(substitute_player_id or "").strip()
    start_id = str(starter_player_id or "").strip()
    if played_full_set and sub_id:
        return sub_id
    return start_id or sub_id


def _parse_action_points(extra_payload: dict[str, Any]) -> float:
    raw_val = extra_payload.get("points")
    if raw_val is None:
        raw_val = extra_payload.get("weight", DEFAULT_ACTION_POINTS)
    try:
        return float(raw_val) if raw_val is not None else DEFAULT_ACTION_POINTS
    except (TypeError, ValueError):
        return DEFAULT_ACTION_POINTS


async def _resolve_action_id(
    db,
    chat_id: int | None,
    action_id: str | None,
    action_type: str | None,
    extra_payload: dict[str, Any],
) -> str:
    if action_id:
        return str(action_id)

    title = (action_type or "").strip()
    if not title:
        raise HTTPException(status_code=422, detail="action_id or action_type is required")

    if chat_id is not None:
        existing = await _db(
            lambda: db.table("community_actions")
            .select("id, title")
            .eq("chat_id", chat_id)
            .execute()
        )
        for row in (existing.data or []):
            if (row.get("title") or "").strip().lower() == title.lower():
                return str(row["id"])

        points_val = _parse_action_points(extra_payload)
        created = await _db(
            lambda: db.table("community_actions")
            .insert({"chat_id": chat_id, "title": title, "points": points_val})
            .execute()
        )
        if created.data and created.data[0].get("id"):
            return str(created.data[0]["id"])

        refetched = await _db(
            lambda: db.table("community_actions")
            .select("id, title")
            .eq("chat_id", chat_id)
            .execute()
        )
        for row in (refetched.data or []):
            if (row.get("title") or "").strip().lower() == title.lower():
                return str(row["id"])

    raise HTTPException(status_code=422, detail="Unable to resolve action_id")