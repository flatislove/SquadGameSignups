from __future__ import annotations

import asyncio
import logging
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update, WebAppInfo
from telegram.ext import ContextTypes

from backend.core.auth import clear_admin_cache
from backend.core.config import settings
from backend.core.db import get_db

logger = logging.getLogger(__name__)


def _append_startapp_param(base_url: str, startapp_value: str | None) -> str:
    clean_val = str(startapp_value or "").strip()
    if not clean_val or not base_url:
        return base_url

    parsed = urlparse(base_url)
    params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    params["startapp"] = clean_val
    return urlunparse(parsed._replace(query=urlencode(params)))


def _is_telegram_deep_link(url: str) -> bool:
    try:
        host = (urlparse(url).netloc or "").lower()
        return host in ("t.me", "telegram.me", "www.t.me")
    except Exception:
        return False


async def track_chats(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Tracks bot status in chats via my_chat_member updates."""
    result = update.my_chat_member
    if not result or not context.bot:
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

        clear_admin_cache()

        db = get_db()
        try:
            existing_res = await asyncio.to_thread(
                lambda: db.table("groups")
                .select("title, settings")
                .eq("chat_id", chat.id)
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

            current_settings["bot_active"] = is_active
            current_settings["bot_status"] = member_status
            current_settings["chat_type"] = chat.type
            if chat.username:
                current_settings["chat_username"] = chat.username

            resolved_title = (chat.title or "").strip() or existing_title or "Волейбольная группа"

            await asyncio.to_thread(
                lambda: db.table("groups").upsert(
                    {
                        "chat_id": chat.id,
                        "title": resolved_title,
                        "settings": current_settings,
                    },
                    on_conflict="chat_id",
                ).execute()
            )
        except Exception as e:
            logger.error("Failed to upsert group %s in DB: %s", chat.id, e)


async def start_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if (
        not update.effective_chat
        or update.effective_chat.type != "private"
        or not update.message
        or not context.bot
    ):
        return

    bot_username = (context.bot.username or settings.clean_bot_username or "").strip().lstrip("@")
    base_webapp_url = (settings.webapp_url or "").strip() or (
        f"https://t.me/{bot_username}" if bot_username else ""
    )
    if not base_webapp_url:
        logger.warning("start_command: neither settings.webapp_url nor bot username is configured")
        return

    startapp_arg = context.args[0] if getattr(context, "args", None) else None
    target_url = _append_startapp_param(base_webapp_url, startapp_arg)

    if _is_telegram_deep_link(target_url):
        button = InlineKeyboardButton(text="🏐 Управлять записью", url=target_url)
    else:
        button = InlineKeyboardButton(text="🏐 Управлять записью", web_app=WebAppInfo(url=target_url))

    await update.message.reply_text(
        "Привет! Нажми на кнопку ниже, чтобы открыть мини-приложение для записи на волейбол или создания анонсов:",
        reply_markup=InlineKeyboardMarkup([[button]]),
    )