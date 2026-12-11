from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from aiogram.methods import SendRichMessage
from aiogram.types import InputRichMessage

from backend.app.domains.match_tracker.live_table_formatter import (
    format_live_table_fallback_html,
    format_live_table_rich_html,
)

logger = logging.getLogger(__name__)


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
) -> dict[str, Any]:
    rich_html = format_live_table_rich_html(
        game,
        teams_rows,
        matches_rows,
        players_by_team=players_by_team,
        stats_rows=stats_rows,
    )
    fallback_html = format_live_table_fallback_html(game, teams_rows, matches_rows)

    settings_obj = game.get("settings") if isinstance(game.get("settings"), dict) else {}
    live_table_meta = (
        settings_obj.get("live_table")
        if isinstance(settings_obj.get("live_table"), dict)
        else {}
    )

    community_chat_id = (
        community.get("chat_id")
        if isinstance(community, dict)
        else getattr(community, "chat_id", None)
    )

    chat_id = (
        game.get("chat_id")
        or live_table_meta.get("chat_id")
        or settings_obj.get("chat_id")
        or community_chat_id
    )
    message_id = live_table_meta.get("message_id")
    live_table_url = live_table_meta.get("url") or live_table_meta.get("live_table_url")

    if bot is None:
        return {
            "game_id": str(game_id),
            "status": "prepared",
            "delivered": False,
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
            "reason": "missing_chat_id",
            "chat_id": None,
            "message_id": message_id,
            "live_table_url": live_table_url,
            "matches_count": len(matches_rows),
        }

    delivered = False
    error_detail: str | None = None

    if callable(bot):
        try:
            sent_msg = await bot(
                SendRichMessage(
                    chat_id=chat_id,
                    rich_message=InputRichMessage(html=rich_html),
                )
            )
            sent_id = getattr(sent_msg, "message_id", None)
            if sent_id is not None:
                message_id = sent_id
            delivered = True
        except Exception as exc:
            error_detail = str(exc) or exc.__class__.__name__
            logger.warning(
                "RICH_SEND_ERR | game_id=%s chat_id=%s reason=%r",
                game_id,
                chat_id,
                exc,
            )

    if not delivered:
        try:
            if message_id is not None and hasattr(bot, "edit_message_text"):
                await bot.edit_message_text(
                    chat_id=chat_id,
                    message_id=message_id,
                    text=fallback_html,
                    parse_mode="HTML",
                )
                delivered = True
                error_detail = None
            elif hasattr(bot, "send_message"):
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
            elif error_detail is None:
                error_detail = "Bot client does not support RichMessage or send_message"
        except Exception as exc:
            error_detail = str(exc) or exc.__class__.__name__
            logger.warning(
                "HTML_FALLBACK_ERR | game_id=%s chat_id=%s reason=%r",
                game_id,
                chat_id,
                exc,
            )

    result: dict[str, Any] = {
        "game_id": str(game_id),
        "status": "published" if delivered else "prepared",
        "delivered": delivered,
        "chat_id": chat_id,
        "message_id": message_id,
        "live_table_url": live_table_url,
        "matches_count": len(matches_rows),
    }
    if error_detail is not None:
        result["error"] = error_detail
    return result
