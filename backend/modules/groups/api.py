import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from backend.core.auth import get_current_user, verify_chat_admin
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway

router = APIRouter(prefix="/api/groups", tags=["groups"])
logger = logging.getLogger(__name__)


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