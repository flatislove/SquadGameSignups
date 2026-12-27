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
_SLOTS_LINE_RE = re.compile(
    r"^👥\s*Слотов:\s*\d+/\d+\s*$",
    re.MULTILINE,
)
_SIGNUPS_COUNT_LINE_RE = re.compile(
    r"^👥\s*Записалось:\s*\d+\s*$",
    re.MULTILINE,
)
_RESERVE_LINE_RE = re.compile(
    r"^⏳\s*Резерв:\s*\d+\s*$",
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
    if confirmed_count is None or reserve_count is None:
        return text_value

    confirmed = max(0, int(confirmed_count))
    reserve = max(0, int(reserve_count))

    if _SIGNUP_LINE_RE.search(text_value):
        limit = max(0, int(player_limit)) if player_limit is not None else 0
        summary_line = format_signup_summary_line(
            confirmed_count=confirmed,
            player_limit=limit,
            reserve_count=reserve,
        )
        return _SIGNUP_LINE_RE.sub(summary_line, text_value, count=1)

    has_slots_format = bool(
        _SLOTS_LINE_RE.search(text_value) or _SIGNUPS_COUNT_LINE_RE.search(text_value)
    )
    if has_slots_format:
        updated = text_value
        total_active = confirmed + reserve
        if player_limit is not None and int(player_limit) > 0:
            limit = int(player_limit)
            slots_shown = min(confirmed, limit) if reserve == 0 else min(total_active, limit)
            status_line = f"👥 Слотов: {slots_shown}/{limit}"
            if _SLOTS_LINE_RE.search(updated):
                updated = _SLOTS_LINE_RE.sub(status_line, updated, count=1)
            elif _SIGNUPS_COUNT_LINE_RE.search(updated):
                updated = _SIGNUPS_COUNT_LINE_RE.sub(status_line, updated, count=1)
        else:
            status_line = f"👥 Записалось: {total_active}"
            if _SIGNUPS_COUNT_LINE_RE.search(updated):
                updated = _SIGNUPS_COUNT_LINE_RE.sub(status_line, updated, count=1)
            elif _SLOTS_LINE_RE.search(updated):
                updated = _SLOTS_LINE_RE.sub(status_line, updated, count=1)

        if reserve > 0:
            reserve_line = f"⏳ Резерв: {reserve}"
            if _RESERVE_LINE_RE.search(updated):
                updated = _RESERVE_LINE_RE.sub(reserve_line, updated, count=1)
            elif _SLOTS_LINE_RE.search(updated):
                updated = _SLOTS_LINE_RE.sub(f"{status_line}\n{reserve_line}", updated, count=1)
            elif _SIGNUPS_COUNT_LINE_RE.search(updated):
                updated = _SIGNUPS_COUNT_LINE_RE.sub(f"{status_line}\n{reserve_line}", updated, count=1)
        elif _RESERVE_LINE_RE.search(updated):
            updated = re.sub(
                r"\n?^⏳\s*Резерв:\s*\d+\s*$",
                "",
                updated,
                count=1,
                flags=re.MULTILINE,
            )
        return updated

    if player_limit is None:
        return text_value

    summary_line = format_signup_summary_line(
        confirmed_count=confirmed,
        player_limit=int(player_limit),
        reserve_count=reserve,
    )
    base = text_value.rstrip()
    return f"{base}\n\n{summary_line}" if base else summary_line


def _is_not_modified_error(exc: Exception) -> bool:
    return "message is not modified" in str(exc).lower()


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
            raise AppError(
                "BOT_UNAVAILABLE",
                "Telegram bot instance is not configured",
                status_code=503,
            )

        rendered_text = inject_signup_summary(
            text_value,
            confirmed_count=confirmed_count,
            player_limit=player_limit,
            reserve_count=reserve_count,
        )

        saved = (
            announcement.published_messages
            if isinstance(announcement.published_messages, list)
            else []
        )
        messages: list[dict[str, int]] = []
        target_chat_id = int(announcement.target_chat_id)

        for item in saved:
            if not isinstance(item, dict) or item.get("message_id") is None:
                continue
            msg_chat_id = int(item.get("chat_id") or target_chat_id)
            msg_id = int(item["message_id"])
            messages.append({"chat_id": msg_chat_id, "message_id": msg_id})

        if messages and messages[0]["chat_id"] == target_chat_id:
            first = messages[0]
            try:
                logger.info(
                    "Editing existing announcement message announcement_id=%s chat_id=%s message_id=%s",
                    announcement.id,
                    first["chat_id"],
                    first["message_id"],
                )
                await self.bot.edit_message_text(
                    chat_id=first["chat_id"],
                    message_id=first["message_id"],
                    text=rendered_text,
                    parse_mode="HTML",
                    reply_markup=reply_markup,
                )
                logger.info(
                    "Successfully edited announcement message announcement_id=%s message_id=%s",
                    announcement.id,
                    first["message_id"],
                )
                return messages
            except Exception as edit_exc:
                if _is_not_modified_error(edit_exc):
                    logger.debug(
                        "Announcement message unchanged announcement_id=%s chat_id=%s message_id=%s",
                        announcement.id,
                        first["chat_id"],
                        first["message_id"],
                    )
                    return messages

                logger.warning(
                    "Failed to edit announcement message announcement_id=%s chat_id=%s message_id=%s (%s: %s); sending replacement",
                    announcement.id,
                    first["chat_id"],
                    first["message_id"],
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
