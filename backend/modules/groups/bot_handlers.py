from __future__ import annotations

import asyncio
import logging
from typing import Any

from backend.core.db import get_db

logger = logging.getLogger(__name__)


def _safe_clear_admin_cache() -> None:
    try:
        from backend.core.auth import clear_admin_cache

        clear_admin_cache()
    except Exception:
        pass


async def handle_my_chat_member_update(update: Any, _context: Any = None) -> None:
    """Сохраняет или обновляет группу в БД по событию my_chat_member."""
    member = getattr(update, "my_chat_member", None)
    if member is None:
        return

    chat = getattr(member, "chat", None)
    new_member = getattr(member, "new_chat_member", None)
    if chat is None or new_member is None:
        return

    chat_type = getattr(chat, "type", None)
    if chat_type not in ("group", "supergroup"):
        return

    member_status = getattr(new_member, "status", None)
    if member_status != "administrator":
        return

    _safe_clear_admin_cache()

    chat_id = int(chat.id)
    db = get_db()

    try:
        existing_res = await asyncio.to_thread(
            lambda: db.table("groups")
            .select("title, settings")
            .eq("chat_id", chat_id)
            .limit(1)
            .execute()
        )

        current_settings: dict[str, Any] = {}
        existing_title: str | None = None
        if existing_res.data:
            row0 = existing_res.data[0]
            if isinstance(row0.get("settings"), dict):
                current_settings = dict(row0["settings"])
            raw_existing_title = str(row0.get("title") or "").strip()
            if raw_existing_title:
                existing_title = raw_existing_title

        current_settings["bot_active"] = True
        current_settings["bot_status"] = member_status
        current_settings["chat_type"] = chat_type
        chat_username = getattr(chat, "username", None)
        if chat_username:
            current_settings["chat_username"] = chat_username

        resolved_title = (
            str(getattr(chat, "title", None) or "").strip()
            or existing_title
            or "Волейбольная группа"
        )

        await asyncio.to_thread(
            lambda: db.table("groups")
            .upsert(
                {
                    "chat_id": chat_id,
                    "title": resolved_title,
                    "settings": current_settings,
                },
                on_conflict="chat_id",
            )
            .execute()
        )
        logger.info("Group upserted to DB: chat_id=%s title=%s", chat_id, resolved_title)
    except Exception as e:
        logger.error("Failed to upsert group %s in DB: %s", chat_id, e)
        raise