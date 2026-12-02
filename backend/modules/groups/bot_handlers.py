from __future__ import annotations

import logging
from typing import Any

from backend.modules.groups.repo import GroupsRepo

logger = logging.getLogger(__name__)


async def handle_my_chat_member_update(update: Any, _context: Any = None) -> None:
    """Сохраняет или обновляет группу в БД только когда бот стал администратором."""
    member = getattr(update, "my_chat_member", None)
    if member is None:
        return

    chat = getattr(member, "chat", None)
    if chat is None or getattr(chat, "type", None) not in ("group", "supergroup"):
        return

    new_member = getattr(member, "new_chat_member", None)
    if getattr(new_member, "status", None) != "administrator":
        return

    from_user = getattr(member, "from_user", None)
    payload = {
        "chat_id": int(chat.id),
        "title": (getattr(chat, "title", None) or str(chat.id)).strip(),
        "owner_id": getattr(from_user, "id", None) if from_user is not None else None,
        "settings": {"use_scoreboard": False},
    }

    saved = await GroupsRepo().upsert_group(payload)
    logger.info("Admin group saved to DB: chat_id=%s title=%s", saved.get("chat_id"), saved.get("title"))