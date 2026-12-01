from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from backend.core.auth import get_current_user, is_superuser, verify_chat_admin
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway

router = APIRouter(prefix="/api/groups", tags=["groups"])
logger = logging.getLogger(__name__)


class GroupSettingsPatchSchema(BaseModel):
    use_scoreboard: bool | None = None


def _is_group_bot_active(group: dict[str, Any]) -> bool:
    raw_settings = group.get("settings")
    if isinstance(raw_settings, dict) and "bot_active" in raw_settings:
        return bool(raw_settings.get("bot_active"))
    return True


def _parse_chat_id(raw_chat_id: Any) -> int | None:
    if raw_chat_id is None or isinstance(raw_chat_id, bool):
        return None
    try:
        return int(raw_chat_id)
    except (TypeError, ValueError):
        return None


async def _ensure_group_admin(chat_id: int, user: dict[str, Any]) -> None:
    raw_user_id = user.get("id")
    if raw_user_id is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    try:
        parsed_user_id = int(raw_user_id)
    except (TypeError, ValueError):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    if is_superuser(parsed_user_id):
        return

    bot = getattr(telegram_gateway, "_bot", None)
    if not bot:
        logger.warning("Telegram bot instance is not available for chat member check")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Бот недоступен")

    allowed = await verify_chat_admin(bot, chat_id, parsed_user_id)
    if not allowed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")


def _extract_group_settings(group: dict[str, Any]) -> dict[str, Any]:
    raw_settings = group.get("settings")
    merged = dict(raw_settings) if isinstance(raw_settings, dict) else {}
    merged["use_scoreboard"] = bool(merged.get("use_scoreboard", False))
    return merged


@router.get("/admin-chats")
async def get_admin_chats(user: dict = Depends(get_current_user)):
    """
    Returns list of groups where current user is admin or creator,
    and bot is active.
    """
    db = get_db()
    user_id = user.get("id")

    if not user_id:
        return []

    bot = getattr(telegram_gateway, "_bot", None)
    if not bot:
        logger.warning("Telegram bot instance is not available for chat member check")
        return []

    try:
        res = await asyncio.to_thread(lambda: db.table("groups").select("*").execute())
        groups = res.data or []

        candidates: list[tuple[int, str]] = []
        for group in groups:
            if not _is_group_bot_active(group):
                continue
            chat_id = _parse_chat_id(group.get("chat_id"))
            if chat_id is None:
                continue
            title = str(group.get("title") or "").strip() or "Волейбольная группа"
            candidates.append((chat_id, title))

        if not candidates:
            return []

        parsed_user_id = int(user_id)
        checks = await asyncio.gather(
            *(verify_chat_admin(bot, chat_id, parsed_user_id) for chat_id, _ in candidates),
            return_exceptions=True,
        )

        admin_chats: list[dict[str, Any]] = []
        for (chat_id, title), allowed in zip(candidates, checks):
            if isinstance(allowed, Exception):
                logger.warning("Admin check failed for chat %s and user %s: %s", chat_id, parsed_user_id, allowed)
                continue
            if bool(allowed):
                admin_chats.append({
                    "id": chat_id,
                    "title": title,
                })

        return admin_chats
    except Exception as e:
        logger.error("Critical error fetching admin chats for user %s: %s", user_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{chat_id}/settings")
async def get_group_settings(
    chat_id: int,
    user: dict = Depends(get_current_user),
):
    await _ensure_group_admin(chat_id, user)
    db = get_db()

    try:
        res = await asyncio.to_thread(
            lambda: db.table("groups")
            .select("chat_id, title, settings")
            .eq("chat_id", int(chat_id))
            .limit(1)
            .execute()
        )
        if not res.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Группа не найдена")

        group = res.data[0]
        settings_data = _extract_group_settings(group)
        return {
            "chat_id": int(chat_id),
            "title": str(group.get("title") or "").strip() or "Волейбольная группа",
            "settings": settings_data,
            "use_scoreboard": settings_data["use_scoreboard"],
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error reading settings for group %s: %s", chat_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/{chat_id}/settings")
async def update_group_settings(
    chat_id: int,
    payload: GroupSettingsPatchSchema,
    user: dict = Depends(get_current_user),
):
    await _ensure_group_admin(chat_id, user)
    db = get_db()

    try:
        res = await asyncio.to_thread(
            lambda: db.table("groups")
            .select("chat_id, title, settings")
            .eq("chat_id", int(chat_id))
            .limit(1)
            .execute()
        )
        if not res.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Группа не найдена")

        group = res.data[0]
        next_settings = dict(group.get("settings")) if isinstance(group.get("settings"), dict) else {}

        if payload.use_scoreboard is not None:
            next_settings["use_scoreboard"] = bool(payload.use_scoreboard)
        elif "use_scoreboard" not in next_settings:
            next_settings["use_scoreboard"] = False

        upd_res = await asyncio.to_thread(
            lambda: db.table("groups")
            .update({"settings": next_settings})
            .eq("chat_id", int(chat_id))
            .execute()
        )
        updated_row = upd_res.data[0] if upd_res.data else {**group, "settings": next_settings}
        normalized_settings = _extract_group_settings(updated_row)

        return {
            "success": True,
            "chat_id": int(chat_id),
            "title": str(updated_row.get("title") or "").strip() or "Волейбольная группа",
            "settings": normalized_settings,
            "use_scoreboard": normalized_settings["use_scoreboard"],
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error updating settings for group %s: %s", chat_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")