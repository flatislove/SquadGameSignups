from __future__ import annotations

import logging
import re
from typing import Any

from backend.app.core.errors import AppError
from backend.app.domains.announcements.models import Announcement

logger = logging.getLogger(__name__)

_SIGNUP_LINE_RE = re.compile(
    r"^Основной список:\s*\d+/\d+;\s*Резерв:\s*\d+\s*$",
    re.MULTILINE,
)


def format_signup_summary_line(
    *,
    confirmed_count: int,
    player_limit: int,
    reserve_count: int,
) -> str:
    return (
        f"Основной список: {max(0, int(confirmed_count))}/{max(0, int(player_limit))}; "
        f"Резерв: {max(0, int(reserve_count))}"
    )


def inject_signup_summary(
    text_value: str,
    *,
    confirmed_count: int | None = None,
    player_limit: int | None = None,
    reserve_count: int | None = None,
) -> str:
    if confirmed_count is None or player_limit is None or reserve_count is None:
        return text_value

    summary_line = format_signup_summary_line(
        confirmed_count=confirmed_count,
        player_limit=player_limit,
        reserve_count=reserve_count,
    )
    if _SIGNUP_LINE_RE.search(text_value):
        return _SIGNUP_LINE_RE.sub(summary_line, text_value, count=1)

    base = text_value.rstrip()
    return f"{base}\n\n{summary_line}" if base else summary_line


class AnnouncementPublisher:
    def __init__(self, bot: Any | None = None) -> None:
        self.bot = bot

    async def send_or_edit(
        self,
        announcement: Announcement,
        text_value: str,
        reply_markup: Any | None = None,
        *,
        confirmed_count: int | None = None,
        player_limit: int | None = None,
        reserve_count: int | None = None,
    ) -> list[dict[str, int]]:
        if self.bot is None:
            logger.error(
                "Telegram bot is not configured while sending announcement_id=%s target_chat_id=%s",
                announcement.id,
                announcement.target_chat_id,
            )
            raise AppError("BOT_UNAVAILABLE", "Telegram bot instance is not configured", status_code=503)

        rendered_text = inject_signup_summary(
            text_value,
            confirmed_count=confirmed_count,
            player_limit=player_limit,
            reserve_count=reserve_count,
        )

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
                    text=rendered_text,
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
                len(rendered_text),
                reply_markup is not None,
            )
            logger.debug("Announcement HTML text for announcement_id=%s: %s", announcement.id, rendered_text)
            sent = await self.bot.send_message(
                chat_id=target_chat_id,
                text=rendered_text,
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
