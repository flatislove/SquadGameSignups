from __future__ import annotations

import logging
from typing import Any

from aiogram import F, Router
from aiogram.types import ChatMemberUpdated, Message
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


def _get_bot_from_event(event: ChatMemberUpdated | Message) -> Any:
    return getattr(event, "bot", None)


async def _sync_group_title(
    *,
    chat_id: int,
    raw_title: str | None,
    chat_type: str,
    bot: Any,
    reason: str,
) -> None:
    payload = TelegramGroupUpsertIn(
        telegram_chat_id=chat_id,
        title=_normalize_chat_title(raw_title, chat_id),
        chat_type=chat_type,
    )
    logger.info(
        "BOT_SYNC_GROUP_TITLE (%s) | chat_id=%s title=%r type=%s",
        reason,
        chat_id,
        payload.title,
        payload.chat_type,
    )
    try:
        async with AsyncSessionLocal() as session:
            async with session.begin():
                service = CommunitiesService(session, bot=bot)
                await service.upsert_from_telegram_chat(payload)
    except SQLAlchemyError as exc:
        logger.error(
            "Failed to sync community title for chat_id=%s (%s): %s",
            chat_id,
            reason,
            exc,
            exc_info=True,
        )
        raise


@router.my_chat_member()
async def on_my_chat_member(event: ChatMemberUpdated) -> None:
    if event.chat.type not in GROUP_CHAT_TYPES:
        return

    old_status = (event.old_chat_member.status or "").strip().lower()
    new_status = (event.new_chat_member.status or "").strip().lower()
    chat_id = int(event.chat.id)

    if old_status not in ACTIVE_STATUSES and new_status in ACTIVE_STATUSES:
        actor_tg_id = event.from_user.id if event.from_user else None
        logger.info(
            "BOT_JOINED_GROUP | chat_id=%s title=%r type=%s actor_tg_id=%s %s->%s",
            chat_id,
            event.chat.title,
            event.chat.type,
            actor_tg_id,
            old_status,
            new_status,
        )
        await _sync_group_title(
            chat_id=chat_id,
            raw_title=event.chat.title,
            chat_type=event.chat.type,
            bot=_get_bot_from_event(event),
            reason="joined",
        )
        return

    if new_status in ACTIVE_STATUSES and event.chat.title:
        await _sync_group_title(
            chat_id=chat_id,
            raw_title=event.chat.title,
            chat_type=event.chat.type,
            bot=_get_bot_from_event(event),
            reason="my_chat_member_update",
        )


@router.message(F.chat.type.in_(GROUP_CHAT_TYPES), F.new_chat_title)
async def on_new_chat_title(message: Message) -> None:
    chat_id = int(message.chat.id)
    new_title = message.new_chat_title or message.chat.title
    await _sync_group_title(
        chat_id=chat_id,
        raw_title=new_title,
        chat_type=message.chat.type,
        bot=_get_bot_from_event(message),
        reason="new_chat_title_message",
    )
