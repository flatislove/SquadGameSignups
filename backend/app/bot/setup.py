from __future__ import annotations

import logging

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode

from backend.app.bot.chat_member import router as chat_member_router
from backend.app.bot.router import router as bot_router
from backend.app.core.config import settings

logger = logging.getLogger("squad.bot")


def configure_bot_logging() -> None:
    root_logger = logging.getLogger()
    if not root_logger.handlers:
        logging.basicConfig(
            level=logging.INFO,
            format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
        )
    logger.setLevel(logging.INFO)


def _normalize_bot_token(token: str | None) -> str:
    cleaned = (token or "").strip()
    if not cleaned:
        raise ValueError("Bot token is missing or empty")
    return cleaned


def create_bot_and_dispatcher() -> tuple[Bot, Dispatcher]:
    token = _normalize_bot_token(settings.bot_token)
    bot = Bot(
        token=token,
        default=DefaultBotProperties(parse_mode=ParseMode.HTML),
    )
    dp = Dispatcher()
    dp.include_router(bot_router)
    dp.include_router(chat_member_router)
    return bot, dp
