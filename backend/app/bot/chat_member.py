from __future__ import annotations

import logging
from typing import Any

from aiogram import Router
from aiogram.types import ChatMemberUpdated
from sqlalchemy.exc import SQLAlchemyError

from backend.app.db.session import AsyncSessionLocal
from backend.app.domains.communities.schemas import TelegramGroupUpsertIn
from backend.app.domains.communities.service import CommunitiesService

logger = logging.getLogger("squad.bot.chat_member")

router = Router(name="bot_chat_member")

ACTIVE_STATUSES: frozenset[str] = frozenset({"member", "administrator"})
GROUP_CHAT_TYPES: frozenset[str] = frozenset({"group", "supergroup"})


def _normalize_chat_title(title: str | None, chat_id: int) -> str:
    cleaned = " ".join((title or "").strip().split())
    if not cleaned:
        cleaned = f"Chat {chat_id}"
    return cleaned[:128]


def _get_bot_from_event(event: ChatMemberUpdated) -> Any:
    return getattr(event, "bot", None)


@router.my_chat_member()
async def on_my_chat_member(event: ChatMemberUpdated) -> None:
    if event.chat.type not in GROUP_CHAT_TYPES:
        return

    old_status = (event.old_chat_member.status or "").strip().lower()
    new_status = (event.new_chat_member.status or "").strip().lower()

    if old_status not in ACTIVE_STATUSES and new_status in ACTIVE_STATUSES:
        actor_tg_id = event.from_user.id if event.from_user else None
        payload = TelegramGroupUpsertIn(
            telegram_chat_id=int(event.chat.id),
            title=_normalize_chat_title(event.chat.title, int(event.chat.id)),
            chat_type=event.chat.type,
        )
        logger.info(
            "BOT_JOINED_GROUP | chat_id=%s title=%r type=%s actor_tg_id=%s %s->%s",
            event.chat.id,
            payload.title,
            payload.chat_type,
            actor_tg_id,
            old_status,
            new_status,
        )
        try:
            async with AsyncSessionLocal() as session:
                async with session.begin():
                    service = CommunitiesService(session, bot=_get_bot_from_event(event))
                    await service.upsert_from_telegram_chat(payload)
        except SQLAlchemyError as exc:
            logger.error(
                "Failed to upsert community for joined chat_id=%s: %s",
                event.chat.id,
                exc,
                exc_info=True,
            )
            raise
