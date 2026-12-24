from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.scoreboard import (
    ScoreboardService,
    ScoreUpdatePayload,
    TimerControlPayload,
)

logger = logging.getLogger(__name__)


def _safe_score(value: Any, default: int = 0) -> int:
    if value is None:
        return default
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return default


def _log_sync_result(action: str, game_id: UUID, result: Any) -> None:
    if result is None:
        return
    if getattr(result, "ok", True) is False:
        logger.warning(
            "Scoreboard %s skipped/failed for game_id=%s (board=%s, reason=%s)",
            action,
            game_id,
            getattr(result, "board_id", None),
            getattr(result, "reason", None) or getattr(result, "error", None),
        )


async def sync_scoreboard_score(
    session: AsyncSession,
    *,
    game_id: UUID,
    community_id: UUID | None = None,
    explicit_board_id: str | None = None,
    left: int | None = None,
    right: int | None = None,
    left_delta: int = 0,
    right_delta: int = 0,
) -> None:
    try:
        sb = ScoreboardService(session=session)
        result = await sb.sync_score(
            ScoreUpdatePayload(
                left=left,
                right=right,
                left_delta=left_delta,
                right_delta=right_delta,
                switch_mode=True,
            ),
            game_id=game_id,
            community_id=community_id,
            explicit_board_id=explicit_board_id,
        )
        _log_sync_result("score", game_id, result)
    except Exception:
        logger.warning(
            "Failed to sync score to scoreboard for game_id=%s",
            game_id,
            exc_info=True,
        )


async def sync_scoreboard_timer(
    session: AsyncSession,
    *,
    game_id: UUID,
    community_id: UUID | None = None,
    explicit_board_id: str | None = None,
    running: bool,
) -> None:
    try:
        sb = ScoreboardService(session=session)
        result = await sb.sync_timer(
            TimerControlPayload(running=running, switch_mode=False),
            game_id=game_id,
            community_id=community_id,
            explicit_board_id=explicit_board_id,
        )
        _log_sync_result("timer", game_id, result)
    except Exception:
        logger.warning(
            "Failed to sync timer to scoreboard for game_id=%s",
            game_id,
            exc_info=True,
        )


async def sync_scoreboard_for_match_result(
    session: AsyncSession,
    *,
    game_id: UUID,
    community_id: UUID | None,
    match_row: dict[str, Any],
    match_status: str,
    explicit_board_id: str | None = None,
) -> None:
    left_score = _safe_score(match_row.get("team_a_score"))
    right_score = _safe_score(match_row.get("team_b_score"))
    normalized_status = (match_status or "").strip().lower()

    await sync_scoreboard_score(
        session,
        game_id=game_id,
        community_id=community_id,
        explicit_board_id=explicit_board_id,
        left=left_score,
        right=right_score,
    )
    if normalized_status == "finished":
        await sync_scoreboard_timer(
            session,
            game_id=game_id,
            community_id=community_id,
            explicit_board_id=explicit_board_id,
            running=False,
        )
