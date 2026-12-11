from __future__ import annotations

import logging
from typing import Any

from backend.app.core.errors import AppError
from backend.app.domains.announcements.models import Announcement

logger = logging.getLogger(__name__)


class AnnouncementPublisher:
    def __init__(self, bot: Any | None = None) -> None:
        self.bot = bot

    async def send_or_edit(
        self,
        announcement: Announcement,
        text_value: str,
        reply_markup: Any | None = None,
    ) -> list[dict[str, int]]:
        if self.bot is None:
            logger.error(
                "Telegram bot is not configured while sending announcement_id=%s target_chat_id=%s",
                announcement.id,
                announcement.target_chat_id,
            )
            raise AppError("BOT_UNAVAILABLE", "Telegram bot instance is not configured", status_code=503)

        saved = announcement.published_messages if isinstance(announcement.published_messages, list) else []
        messages = [item for item in saved if isinstance(item, dict)]
        target_chat_id = int(announcement.target_chat_id)

        if messages:
            first = messages[0]
            try:
                logger.info(
                    "Editing existing announcement message announcement_id=%s chat_id=%s message_id=%s",
                    announcement.id,
                    first.get("chat_id"),
                    first.get("message_id"),
                )
                await self.bot.edit_message_text(
                    chat_id=int(first["chat_id"]),
                    message_id=int(first["message_id"]),
                    text=text_value,
                    parse_mode="HTML",
                    reply_markup=reply_markup,
                )
                logger.info(
                    "Successfully edited announcement message announcement_id=%s message_id=%s",
                    announcement.id,
                    first.get("message_id"),
                )
                return messages
            except Exception as edit_exc:
                logger.warning(
                    "Failed to edit announcement message announcement_id=%s chat_id=%s message_id=%s (%s: %s); sending replacement",
                    announcement.id,
                    first.get("chat_id"),
                    first.get("message_id"),
                    type(edit_exc).__name__,
                    edit_exc,
                    exc_info=True,
                )

        try:
            logger.info(
                "Sending announcement message announcement_id=%s target_chat_id=%s text_len=%s has_markup=%s",
                announcement.id,
                target_chat_id,
                len(text_value),
                reply_markup is not None,
            )
            logger.debug("Announcement HTML text for announcement_id=%s: %s", announcement.id, text_value)
            sent = await self.bot.send_message(
                chat_id=target_chat_id,
                text=text_value,
                parse_mode="HTML",
                reply_markup=reply_markup,
            )
        except Exception as exc:
            logger.exception(
                "Failed to send announcement message announcement_id=%s target_chat_id=%s error_type=%s error=%s",
                announcement.id,
                target_chat_id,
                type(exc).__name__,
                exc,
            )
            raise AppError(
                "TELEGRAM_SEND_FAILED",
                f"Не удалось отправить анонс в Telegram: {exc}",
                status_code=502,
            ) from exc

        logger.info(
            "Sent announcement message announcement_id=%s target_chat_id=%s message_id=%s",
            announcement.id,
            target_chat_id,
            sent.message_id,
        )
        return [{"chat_id": target_chat_id, "message_id": int(sent.message_id)}]
