from __future__ import annotations

import asyncio
import hmac
import logging
from typing import Any

from fastapi import APIRouter, Header, HTTPException, Query, status

from backend.api.match_common import _db
from backend.core.config import settings
from backend.core.db import get_db

router = APIRouter(prefix="/api/scoreboard", tags=["scoreboard"])
logger = logging.getLogger(__name__)


def _verify_scoreboard_token(x_scoreboard_token: str | None) -> None:
    expected = (settings.SCOREBOARD_API_TOKEN or "").strip()
    if not expected:
        return
    provided = (x_scoreboard_token or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid scoreboard token",
        )


async def _find_target_game(
    db,
    game_id: str | None,
    chat_id: int | None,
) -> dict[str, Any] | None:
    if game_id:
        res = await _db(
            lambda: db.table("games")
            .select("id, chat_id, status, date, start_time, created_at")
            .eq("id", str(game_id))
            .limit(1)
            .execute()
        )
        return res.data[0] if res.data else None

    if chat_id is not None:
        res = await _db(
            lambda: db.table("games")
            .select("id, chat_id, status, date, start_time, created_at")
            .eq("chat_id", int(chat_id))
            .in_("status", ["open", "live"])
            .order("created_at", desc=True)
            .limit(5)
            .execute()
        )
        rows = res.data or []
        if rows:
            live_game = next(
                (g for g in rows if str(g.get("status") or "").strip().lower() == "live"),
                None,
            )
            return live_game or rows[0]

    res = await _db(
        lambda: db.table("games")
        .select("id, chat_id, status, date, start_time, created_at")
        .eq("status", "live")
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


@router.get("/state")
async def get_scoreboard_state(
    game_id: str | None = Query(default=None),
    chat_id: int | None = Query(default=None),
    x_scoreboard_token: str | None = Header(default=None),
):
    _verify_scoreboard_token(x_scoreboard_token)
    db = get_db()

    try:
        game = await _find_target_game(db, game_id=game_id, chat_id=chat_id)
        if not game:
            return {
                "active": False,
                "show_score_on_screen": False,
                "poll_interval_seconds": settings.SCOREBOARD_POLL_INTERVAL_SECONDS,
                "game_id": None,
                "match_id": None,
                "match_status": "idle",
                "set_number": 0,
                "team_a": {"id": None, "name": "A", "score": 0},
                "team_b": {"id": None, "name": "B", "score": 0},
            }

        gid = str(game["id"])
        teams_res, matches_res = await asyncio.gather(
            _db(lambda: db.table("game_teams").select("id, name").eq("game_id", gid).execute()),
            _db(
                lambda: db.table("game_matches")
                .select("*")
                .eq("game_id", gid)
                .order("match_order", desc=True)
                .limit(10)
                .execute()
            ),
        )

        teams_by_id = {
            str(t["id"]): str(t.get("name") or "").strip() or f"Команда {idx + 1}"
            for idx, t in enumerate(teams_res.data or [])
            if t.get("id") is not None
        }
        matches = matches_res.data or []
        live_match = next(
            (m for m in matches if str(m.get("match_status") or "").strip().lower() == "live"),
            None,
        )
        current_match = live_match or (matches[0] if matches else None)

        if not current_match:
            return {
                "active": False,
                "show_score_on_screen": False,
                "poll_interval_seconds": settings.SCOREBOARD_POLL_INTERVAL_SECONDS,
                "game_id": gid,
                "game_status": game.get("status"),
                "match_id": None,
                "match_status": "idle",
                "set_number": 0,
                "team_a": {"id": None, "name": "A", "score": 0},
                "team_b": {"id": None, "name": "B", "score": 0},
            }

        team_a_id = str(current_match.get("team_a_id") or "")
        team_b_id = str(current_match.get("team_b_id") or "")
        m_status = str(current_match.get("match_status") or "idle").strip().lower()
        show_screen = bool(current_match.get("show_score_on_screen", True))

        return {
            "active": m_status == "live" and show_screen,
            "show_score_on_screen": show_screen,
            "poll_interval_seconds": settings.SCOREBOARD_POLL_INTERVAL_SECONDS,
            "game_id": gid,
            "game_status": game.get("status"),
            "match_id": str(current_match["id"]),
            "match_status": m_status,
            "set_number": int(current_match.get("set_number") or 1),
            "team_a": {
                "id": team_a_id or None,
                "name": teams_by_id.get(team_a_id, "Команда А"),
                "score": max(0, int(current_match.get("team_a_score") or 0)),
            },
            "team_b": {
                "id": team_b_id or None,
                "name": teams_by_id.get(team_b_id, "Команда Б"),
                "score": max(0, int(current_match.get("team_b_score") or 0)),
            },
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Error building scoreboard state: %s", exc, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")