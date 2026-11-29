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
        res = db.table("groups").select("*").execute()
        groups = res.data or []

        admin_chats = []
        for group in groups:
            if not _is_group_bot_active(group):
                continue
            chat_id = group.get("chat_id")
            if chat_id is None:
                continue

            if await verify_chat_admin(bot, int(chat_id), int(user_id)):
                admin_chats.append({
                    "id": chat_id,
                    "title": group.get("title") or "Волейбольная группа",
                })

        return admin_chats
    except Exception as e:
        logger.error("Critical error fetching admin chats for user %s: %s", user_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")