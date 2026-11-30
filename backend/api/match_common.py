from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import HTTPException, status

from backend.core.auth import is_superuser, verify_chat_admin
from backend.core.telegram_gateway import telegram_gateway

logger = logging.getLogger(__name__)

VALID_MATCH_STATUSES = ("pending", "scheduled", "live", "finished")
LOCKED_GAME_STATUSES = ("closed", "cancelled")
DEFAULT_ACTION_POINTS = 1.0

# Реестр активных замен в рамках партии: match_id -> list[dict]
ACTIVE_MATCH_SUBSTITUTIONS: dict[str, list[dict[str, Any]]] = {}


async def _db(fn):
    return await asyncio.to_thread(fn)


def _game_chat_id(game: dict) -> int | None:
    raw = game.get("chat_id")
    if raw is None:
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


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
    if is_superuser(user_id):
        return True
    bot = getattr(telegram_gateway, "_bot", None)
    if not chat_id or user_id is None or not bot:
        return False
    try:
        return bool(await verify_chat_admin(bot, int(chat_id), int(user_id)))
    except Exception as e:
        logger.warning("Failed to check admin rights for user %s in chat %s: %s", user_id, chat_id, e)
        return False


async def _check_game_admin_by_id(db, game_id: str, user_id: int | None) -> bool:
    if is_superuser(user_id):
        return True
    chat_id = await _get_game_chat_id(db, game_id)
    return await _check_chat_admin(chat_id, user_id)


async def _ensure_game_writable(
    db,
    game_id: str,
    user_id: int | None,
    allow_closed_edit: bool = False,
) -> dict[str, Any]:
    game = await _get_game_record(db, game_id)
    if not game:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Game not found")

    if not await _check_chat_admin(_game_chat_id(game), user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin rights required")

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
    return substitute_player_id if played_full_set else starter_player_id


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

        raw_weight = extra_payload.get("weight", DEFAULT_ACTION_POINTS)
        try:
            points_val = float(raw_weight) if raw_weight is not None else DEFAULT_ACTION_POINTS
        except (TypeError, ValueError):
            points_val = DEFAULT_ACTION_POINTS

        created = await _db(
            lambda: db.table("community_actions")
            .insert({"chat_id": chat_id, "title": title, "points": points_val})
            .execute()
        )
        if created.data and created.data[0].get("id"):
            return str(created.data[0]["id"])

    raise HTTPException(status_code=422, detail="Unable to resolve action_id")