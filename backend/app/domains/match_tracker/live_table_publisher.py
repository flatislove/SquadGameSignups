from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from aiogram.methods import EditMessageText, SendRichMessage
from aiogram.types import InputRichMessage

from backend.app.domains.match_tracker.live_table_formatter import (
    format_live_table_fallback_html,
    format_live_table_rich_html,
)

logger = logging.getLogger(__name__)


def _build_message_link(chat_id: int | str, message_id: int | str) -> str | None:
    raw_chat = str(chat_id).strip()
    if raw_chat.startswith("-100"):
        internal_id = raw_chat[4:]
        if internal_id.isdigit():
            return f"https://t.me/c/{internal_id}/{message_id}"
    return None


async def deliver_live_table_message(
    *,
    bot: Any | None,
    game_id: UUID,
    game: dict[str, Any],
    community: Any,
    teams_rows: list[dict[str, Any]],
    matches_rows: list[dict[str, Any]],
    players_by_team: dict[str, list[str]] | None = None,
    stats_rows: list[list[str]] | None = None,
    action_logs: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    rich_html = format_live_table_rich_html(
        game,
        teams_rows,
        matches_rows,
        players_by_team=players_by_team,
        stats_rows=stats_rows,
        action_logs=action_logs,
    )
    fallback_html = format_live_table_fallback_html(game, teams_rows, matches_rows)

    settings_obj = game.get("settings") if isinstance(game.get("settings"), dict) else {}
    live_table_meta = (
        dict(settings_obj.get("live_table"))
        if isinstance(settings_obj.get("live_table"), dict)
        else {}
    )

    community_chat_id = (
        community.get("chat_id")
        if isinstance(community, dict)
        else getattr(community, "chat_id", None)
    )

    chat_id = (
        game.get("target_chat_id")
        or game.get("chat_id")
        or live_table_meta.get("chat_id")
        or settings_obj.get("chat_id")
        or community_chat_id
    )
    message_id = live_table_meta.get("message_id") or game.get("message_id")
    live_table_url = live_table_meta.get("url") or live_table_meta.get("live_table_url")

    if bot is None:
        return {
            "game_id": str(game_id),
            "status": "prepared",
            "delivered": False,
            "updated": False,
            "reason": "bot_not_configured",
            "chat_id": chat_id,
            "message_id": message_id,
            "live_table_url": live_table_url,
            "matches_count": len(matches_rows),
        }

    if chat_id is None:
        return {
            "game_id": str(game_id),
            "status": "prepared",
            "delivered": False,
            "updated": False,
            "reason": "missing_chat_id",
            "chat_id": None,
            "message_id": message_id,
            "live_table_url": live_table_url,
            "matches_count": len(matches_rows),
        }

    delivered = False
    was_edited = False
    error_detail: str | None = None
    rich_payload = InputRichMessage(html=rich_html)

    # 1. Редактируем существующее Rich-сообщение на месте
    if message_id is not None and callable(bot):
        try:
            await bot(
                EditMessageText(
                    chat_id=chat_id,
                    message_id=message_id,
                    rich_message=rich_payload,
                )
            )
            delivered = True
            was_edited = True
        except Exception as exc:
            exc_text = str(exc).lower()
            if "message is not modified" in exc_text:
                delivered = True
                was_edited = True
            else:
                error_detail = str(exc) or exc.__class__.__name__
                logger.warning(
                    "RICH_EDIT_ERR | game_id=%s chat_id=%s message_id=%s reason=%r",
                    game_id,
                    chat_id,
                    message_id,
                    exc,
                )

    # 2. Первичная публикация Rich-сообщения (если message_id ещё нет)
    if not delivered and message_id is None and callable(bot):
        try:
            sent_msg = await bot(
                SendRichMessage(
                    chat_id=chat_id,
                    rich_message=rich_payload,
                )
            )
            sent_id = getattr(sent_msg, "message_id", None)
            if sent_id is not None:
                message_id = sent_id
            delivered = True
            error_detail = None
        except Exception as exc:
            error_detail = str(exc) or exc.__class__.__name__
            logger.warning(
                "RICH_SEND_ERR | game_id=%s chat_id=%s reason=%r",
                game_id,
                chat_id,
                exc,
            )

    # 3. Фоллбэк только если RichMessage недоступен/упал
    if not delivered:
        if message_id is not None and hasattr(bot, "edit_message_text"):
            try:
                await bot.edit_message_text(
                    chat_id=chat_id,
                    message_id=message_id,
                    text=fallback_html,
                    parse_mode="HTML",
                )
                delivered = True
                was_edited = True
                error_detail = None
            except Exception as exc:
                if "message is not modified" in str(exc).lower():
                    delivered = True
                    was_edited = True
                    error_detail = None
                else:
                    error_detail = str(exc) or exc.__class__.__name__
                    logger.warning(
                        "HTML_EDIT_FALLBACK_ERR | game_id=%s chat_id=%s message_id=%s reason=%r",
                        game_id,
                        chat_id,
                        message_id,
                        exc,
                    )
        elif hasattr(bot, "send_message"):
            try:
                sent = await bot.send_message(
                    chat_id=chat_id,
                    text=fallback_html,
                    parse_mode="HTML",
                )
                sent_id = getattr(sent, "message_id", None)
                if sent_id is not None:
                    message_id = sent_id
                delivered = True
                error_detail = None
            except Exception as exc:
                error_detail = str(exc) or exc.__class__.__name__
                logger.warning(
                    "HTML_FALLBACK_ERR | game_id=%s chat_id=%s reason=%r",
                    game_id,
                    chat_id,
                    exc,
                )

    if delivered and chat_id is not None and message_id is not None and not live_table_url:
        live_table_url = _build_message_link(chat_id, message_id)

    updated_meta: dict[str, Any] = {
        **live_table_meta,
        "chat_id": chat_id,
        "message_id": message_id,
    }
    if live_table_url:
        updated_meta["url"] = live_table_url
        updated_meta["live_table_url"] = live_table_url

    result: dict[str, Any] = {
        "game_id": str(game_id),
        "status": ("updated" if was_edited else "published") if delivered else "prepared",
        "delivered": delivered,
        "updated": was_edited,
        "chat_id": chat_id,
        "message_id": message_id,
        "live_table_url": live_table_url,
        "matches_count": len(matches_rows),
        "live_table_meta": updated_meta,
    }
    if error_detail is not None:
        result["error"] = error_detail
    return result
