from __future__ import annotations

import logging
from typing import Any

from aiogram import Bot, F, Router
from aiogram.exceptions import TelegramAPIError
from aiogram.types import ChatMemberUpdated, Message
from sqlalchemy.exc import SQLAlchemyError

from backend.app.db.session import AsyncSessionLocal
from backend.app.domains.communities.schemas import TelegramGroupUpsertIn
from backend.app.domains.communities.service import CommunitiesService

logger = logging.getLogger("squad.bot.chat_member")

router = Router(name="bot_chat_member")

ACTIVE_STATUSES: frozenset[str] = frozenset({"member", "administrator", "creator"})
GROUP_CHAT_TYPES: frozenset[str] = frozenset({"group", "supergroup"})


def _normalize_chat_title(title: str | None, chat_id: int) -> str:
    cleaned = " ".join((title or "").strip().split())
    if not cleaned:
        cleaned = f"Chat {chat_id}"
    return cleaned[:128]


def _get_bot_from_event(event: ChatMemberUpdated | Message) -> Any:
    return getattr(event, "bot", None)


def _is_member_status(status: str | None, *, is_member_flag: bool | None = None) -> bool:
    normalized = (status or "").strip().lower()
    if normalized in ACTIVE_STATUSES:
        return True
    if normalized == "restricted":
        return bool(is_member_flag)
    return False


async def is_chat_member(bot: Bot | None, chat_id: int, tg_user_id: int) -> bool:
    """Проверяет, состоит ли пользователь в целевой группе/супергруппе Telegram."""
    if bot is None or tg_user_id <= 0:
        return False
    try:
        member = await bot.get_chat_member(chat_id=int(chat_id), user_id=int(tg_user_id))
    except TelegramAPIError as exc:
        logger.warning(
            "CHAT_MEMBER_CHECK_FAILED | chat_id=%s user_id=%s error=%s",
            chat_id,
            tg_user_id,
            exc,
        )
        return False

    status = getattr(member, "status", None)
    is_member_flag = getattr(member, "is_member", None)
    return _is_member_status(status, is_member_flag=is_member_flag)


async def _set_community_active(
    *,
    chat_id: int,
    raw_title: str | None,
    chat_type: str,
    is_active: bool,
    bot: Any,
    reason: str,
) -> None:
    payload = TelegramGroupUpsertIn(
        telegram_chat_id=chat_id,
        title=_normalize_chat_title(raw_title, chat_id),
        chat_type=chat_type,
    )
    logger.info(
        "BOT_SYNC_COMMUNITY (%s) | chat_id=%s active=%s title=%r type=%s",
        reason,
        chat_id,
        is_active,
        payload.title,
        payload.chat_type,
    )
    try:
        async with AsyncSessionLocal() as session:
            async with session.begin():
                service = CommunitiesService(session, bot=bot)
                community = await service.upsert_from_telegram_chat(payload)
                if community is not None and hasattr(community, "is_active"):
                    community.is_active = is_active
    except SQLAlchemyError as exc:
        logger.error(
            "Failed to sync community state for chat_id=%s (%s): %s",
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
    bot = _get_bot_from_event(event)

    was_active = _is_member_status(
        old_status,
        is_member_flag=getattr(event.old_chat_member, "is_member", None),
    )
    now_active = _is_member_status(
        new_status,
        is_member_flag=getattr(event.new_chat_member, "is_member", None),
    )

    if not was_active and now_active:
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
        await _set_community_active(
            chat_id=chat_id,
            raw_title=event.chat.title,
            chat_type=event.chat.type,
            is_active=True,
            bot=bot,
            reason="joined",
        )
        return

    if was_active and not now_active:
        logger.info(
            "BOT_LEFT_GROUP | chat_id=%s title=%r type=%s %s->%s",
            chat_id,
            event.chat.title,
            event.chat.type,
            old_status,
            new_status,
        )
        await _set_community_active(
            chat_id=chat_id,
            raw_title=event.chat.title,
            chat_type=event.chat.type,
            is_active=False,
            bot=bot,
            reason="left_or_kicked",
        )
        return

    if now_active and event.chat.title:
        await _set_community_active(
            chat_id=chat_id,
            raw_title=event.chat.title,
            chat_type=event.chat.type,
            is_active=True,
            bot=bot,
            reason="my_chat_member_update",
        )


@router.message(F.chat.type.in_(GROUP_CHAT_TYPES), F.new_chat_title)
async def on_new_chat_title(message: Message) -> None:
    chat_id = int(message.chat.id)
    new_title = message.new_chat_title or message.chat.title
    await _set_community_active(
        chat_id=chat_id,
        raw_title=new_title,
        chat_type=message.chat.type,
        is_active=True,
        bot=_get_bot_from_event(message),
        reason="new_chat_title_message",
    )
