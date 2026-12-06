from __future__ import annotations

import logging

from aiogram import Router
from aiogram.types import ChatMemberUpdated

from backend.app.db.session import AsyncSessionLocal
from backend.app.domains.communities.schemas import TelegramGroupUpsertIn
from backend.app.domains.communities.service import CommunitiesService

logger = logging.getLogger("squad.bot.chat_member")

router = Router(name="bot_chat_member")

ACTIVE_STATUSES = {"member", "administrator"}


@router.my_chat_member()
async def on_my_chat_member(event: ChatMemberUpdated) -> None:
    if event.chat.type not in {"group", "supergroup"}:
        return

    old_status = event.old_chat_member.status
    new_status = event.new_chat_member.status

    if old_status not in ACTIVE_STATUSES and new_status in ACTIVE_STATUSES:
        payload = TelegramGroupUpsertIn(
            telegram_chat_id=event.chat.id,
            title=(event.chat.title or f"Chat {event.chat.id}")[:128],
            chat_type=event.chat.type,
            added_by_telegram_id=event.from_user.id if event.from_user else None,
            added_by_username=event.from_user.username if event.from_user else None,
            added_by_full_name=event.from_user.full_name if event.from_user else None,
        )
        logger.info(
            "BOT_JOINED_GROUP | chat_id=%s title=%r type=%s actor_tg_id=%s %s->%s",
            event.chat.id,
            payload.title,
            payload.chat_type,
            payload.added_by_telegram_id,
            old_status,
            new_status,
        )
        async with AsyncSessionLocal() as session:
            async with session.begin():
                service = CommunitiesService(session)
                await service.upsert_from_telegram_chat(payload)