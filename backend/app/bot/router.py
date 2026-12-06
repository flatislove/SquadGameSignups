from __future__ import annotations

import logging

from aiogram import F, Router
from aiogram.filters import CommandStart
from aiogram.types import Message

logger = logging.getLogger("squad.bot.router")

router = Router(name="squad_bot")


@router.message(CommandStart())
async def on_start(message: Message) -> None:
    logger.info(
        "BOT_START | msg_id=%s chat_id=%s user_id=%s",
        message.message_id,
        message.chat.id,
        message.from_user.id if message.from_user else None,
    )
    await message.answer("Бот активен. Используйте меню или команды для работы с записями.")


@router.message(F.text)
async def on_text_fallback(message: Message) -> None:
    logger.debug(
        "BOT_TEXT | msg_id=%s chat_id=%s text=%r",
        message.message_id,
        message.chat.id,
        message.text,
    )