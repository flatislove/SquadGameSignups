import logging
from typing import Any

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update, WebAppInfo
from telegram.ext import ContextTypes

from backend.core.config import settings
from backend.core.db import get_db

logger = logging.getLogger(__name__)


async def track_chats(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Tracks bot status in chats via my_chat_member updates."""
    result = update.my_chat_member
    if not result:
        return

    chat = result.chat
    new_member = result.new_chat_member

    if chat.type in ("group", "supergroup") and new_member.user.id == context.bot.id:
        member_status = new_member.status
        is_active = member_status in ("member", "administrator")

        logger.info(
            "Bot membership updated in chat %s ('%s'): status=%s, active=%s",
            chat.id,
            chat.title,
            member_status,
            is_active,
        )

        db = get_db()
        try:
            existing_res = (
                db.table("groups")
                .select("settings")
                .eq("chat_id", chat.id)
                .limit(1)
                .execute()
            )
            current_settings: dict[str, Any] = {}
            if existing_res.data and isinstance(existing_res.data[0].get("settings"), dict):
                current_settings = dict(existing_res.data[0]["settings"])

            current_settings["bot_active"] = is_active
            current_settings["bot_status"] = member_status

            db.table("groups").upsert(
                {
                    "chat_id": chat.id,
                    "title": chat.title or "Волейбольная группа",
                    "settings": current_settings,
                },
                on_conflict="chat_id",
            ).execute()
        except Exception as e:
            logger.error("Failed to upsert group %s in DB: %s", chat.id, e)


async def start_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.effective_chat or update.effective_chat.type != "private" or not update.message:
        return

    bot_username = (context.bot.username or settings.clean_bot_username).strip().lstrip("@")
    webapp_url = settings.webapp_url or f"https://t.me/{bot_username}"

    keyboard = [
        [
            InlineKeyboardButton(
                text="🏐 Управлять записью",
                web_app=WebAppInfo(url=webapp_url),
            )
        ]
    ]
    await update.message.reply_text(
        "Привет! Нажми на кнопку ниже, чтобы открыть мини-приложение для записи на волейбол или создания анонсов:",
        reply_markup=InlineKeyboardMarkup(keyboard),
    )