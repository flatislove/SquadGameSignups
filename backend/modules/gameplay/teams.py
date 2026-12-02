from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from backend.modules.gameplay.common import (
    ACTIVE_MATCH_SUBSTITUTIONS,
    _db,
    _ensure_game_writable,
    _game_chat_id,
    _resolve_action_id,
    _resolve_set_credit_player,
)
from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.core.permissions import resolve_access_context

router = APIRouter(tags=["match-teams"])
logger = logging.getLogger(__name__)


class TeamCreateOrUpdateSchema(BaseModel):
    game_id: str
    name: str


class LineupAssignSchema(BaseModel):
    game_id: str
    team_id: str
    player_id: str


class LineupReplaceSchema(BaseModel):
    game_id: str
    old_player_id: str
    new_player_id: str
    team_id: str | None = None


class MatchSubstitutionSchema(BaseModel):
    game_id: str
    match_id: str
    team_id: str
    starter_player_id: str
    substitute_player_id: str
    played_full_set: bool = False
    update_lineup: bool = True


async def _require_team_stats_access(game_id: str, user: dict[str, Any]) -> None:
    raw_user_id = user.get("id")
    if raw_user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    ctx = await resolve_access_context(user_id=int(raw_user_id), game_id=str(game_id))
    if not ctx.is_stats:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для управления составами или заменами",
        )


async def _persist_match_substitution_row(db, sub_entry: dict[str, Any]) -> dict[str, Any] | None:
    """Пишет замену в match_substitutions. При несовпадении схемы не роняет запрос."""
    full_payload = {
        "match_id": sub_entry["match_id"],
        "game_id": sub_entry["game_id"],
        "team_id": sub_entry["team_id"],
        "starter_player_id": sub_entry["starter_player_id"],
        "substitute_player_id": sub_entry["substitute_player_id"],
        "played_full_set": sub_entry["played_full_set"],
    }
    try:
        res = await _db(lambda: db.table("match_substitutions").insert(full_payload).execute())
        if getattr(res, "data", None):
            return res.data[0]
    except Exception:
        try:
            res = await _db(
                lambda: db.table("match_substitutions")
                .insert({"match_id": sub_entry["match_id"]})
                .execute()
            )
            if getattr(res, "data", None):
                return res.data[0]
        except Exception as exc:
            logger.debug("match_substitutions insert skipped/fallback: %s", exc)
    return None


async def _swap_player_in_lineup(db, game_id: str, team_id: str, old_player_id: str, new_player_id: str) -> None:
    if str(old_player_id) == str(new_player_id):
        return

    existing = await _db(
        lambda: db.table("game_lineups")
        .select("id, team_id")
        .eq("game_id", game_id)
        .eq("player_id", old_player_id)
        .execute()
    )
    rows = getattr(existing, "data", None) or []
    if not rows:
        return

    old_row = rows[0]
    target_team = str(team_id or old_row.get("team_id") or "")
    new_existing = await _db(
        lambda: db.table("game_lineups")
        .select("id")
        .eq("game_id", game_id)
        .eq("player_id", new_player_id)
        .execute()
    )
    new_rows = getattr(new_existing, "data", None) or []
    if new_rows:
        await _db(
            lambda: db.table("game_lineups")
            .update({"team_id": target_team})
            .eq("id", new_rows[0]["id"])
            .execute()
        )
        await _db(lambda: db.table("game_lineups").delete().eq("id", old_row["id"]).execute())
    else:
        await _db(
            lambda: db.table("game_lineups")
            .update({"player_id": new_player_id, "team_id": target_team})
            .eq("id", old_row["id"])
            .execute()
        )


@router.post("/teams")
async def create_or_update_match_team(
    payload: TeamCreateOrUpdateSchema,
    team_id: str | None = None,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    await _require_team_stats_access(payload.game_id, user)
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="Team name must not be empty")

    try:
        data = {
            "game_id": payload.game_id,
            "name": clean_name,
        }

        if team_id:
            res = await _db(
                lambda: db.table("game_teams")
                .update(data)
                .eq("id", team_id)
                .eq("game_id", payload.game_id)
                .execute()
            )
            rows = getattr(res, "data", None) or []
            if not rows:
                raise HTTPException(status_code=404, detail="Team not found")
            saved_team = rows[0]
        else:
            res = await _db(lambda: db.table("game_teams").insert(data).execute())
            rows = getattr(res, "data", None) or []
            saved_team = rows[0] if rows else data

        return {"success": True, "team": saved_team}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error saving match team: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to save team: {e}")


@router.post("/lineups")
async def assign_match_lineup(
    payload: LineupAssignSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    await _require_team_stats_access(payload.game_id, user)
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    try:
        team_check = await _db(
            lambda: db.table("game_teams")
            .select("id")
            .eq("id", payload.team_id)
            .eq("game_id", payload.game_id)
            .execute()
        )
        if not (getattr(team_check, "data", None) or []):
            raise HTTPException(status_code=404, detail="Team not found in game")

        data = {
            "game_id": payload.game_id,
            "team_id": payload.team_id,
            "player_id": payload.player_id,
        }

        existing = await _db(
            lambda: db.table("game_lineups")
            .select("id")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.player_id)
            .execute()
        )
        existing_rows = getattr(existing, "data", None) or []
        if existing_rows:
            lineup_id = existing_rows[0]["id"]
            res = await _db(
                lambda: db.table("game_lineups")
                .update({"team_id": payload.team_id})
                .eq("id", lineup_id)
                .execute()
            )
        else:
            res = await _db(lambda: db.table("game_lineups").insert(data).execute())

        rows = getattr(res, "data", None) or []
        saved_lineup = rows[0] if rows else data
        return {"success": True, "lineup": saved_lineup}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error assigning lineup: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to assign lineup: {e}")


@router.post("/lineups/replace")
async def replace_match_lineup(
    payload: LineupReplaceSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    await _require_team_stats_access(payload.game_id, user)
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    if str(payload.old_player_id).strip() == str(payload.new_player_id).strip():
        raise HTTPException(status_code=422, detail="old_player_id and new_player_id must differ")

    try:
        existing = await _db(
            lambda: db.table("game_lineups")
            .select("*")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.old_player_id)
            .execute()
        )
        old_rows = getattr(existing, "data", None) or []
        if not old_rows:
            raise HTTPException(status_code=404, detail="Old player lineup not found")

        old_lineup = old_rows[0]
        team_id = payload.team_id or old_lineup.get("team_id")

        new_existing = await _db(
            lambda: db.table("game_lineups")
            .select("id")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.new_player_id)
            .execute()
        )
        new_rows = getattr(new_existing, "data", None) or []

        if new_rows:
            new_lineup_id = new_rows[0]["id"]
            res = await _db(
                lambda: db.table("game_lineups")
                .update({"team_id": team_id})
                .eq("id", new_lineup_id)
                .execute()
            )
            await _db(lambda: db.table("game_lineups").delete().eq("id", old_lineup["id"]).execute())
        else:
            res = await _db(
                lambda: db.table("game_lineups")
                .update({"player_id": payload.new_player_id, "team_id": team_id})
                .eq("id", old_lineup["id"])
                .execute()
            )

        res_updated = await _db(
            lambda: db.table("game_lineups")
            .select("*")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.new_player_id)
            .execute()
        )
        updated_rows = getattr(res_updated, "data", None) or getattr(res, "data", None) or []
        return {"success": True, "lineup": updated_rows[0] if updated_rows else {}}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error replacing lineup: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to replace lineup: {e}")


@router.post("/substitutions")
async def record_match_substitution(
    payload: MatchSubstitutionSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    await _require_team_stats_access(payload.game_id, user)
    db = get_db()
    game = await _ensure_game_writable(
        db, payload.game_id, user.get("id"), allow_closed_edit=allow_closed_edit
    )
    chat_id = _game_chat_id(game)

    starter_id = str(payload.starter_player_id).strip()
    sub_id = str(payload.substitute_player_id).strip()
    if not starter_id or not sub_id or starter_id == sub_id:
        raise HTTPException(
            status_code=422,
            detail="starter_player_id and substitute_player_id must be distinct non-empty IDs",
        )

    try:
        match_res, team_res = await asyncio.gather(
            _db(
                lambda: db.table("game_matches")
                .select("id, game_id, match_status")
                .eq("id", payload.match_id)
                .eq("game_id", payload.game_id)
                .execute()
            ),
            _db(
                lambda: db.table("game_teams")
                .select("id")
                .eq("id", payload.team_id)
                .eq("game_id", payload.game_id)
                .execute()
            ),
        )
        if not (getattr(match_res, "data", None) or []):
            raise HTTPException(status_code=404, detail="Match not found in game")
        if not (getattr(team_res, "data", None) or []):
            raise HTTPException(status_code=404, detail="Team not found in game")

        credit_player_id = _resolve_set_credit_player(
            starter_player_id=starter_id,
            substitute_player_id=sub_id,
            played_full_set=bool(payload.played_full_set),
        )

        sub_entry = {
            "game_id": str(payload.game_id),
            "match_id": str(payload.match_id),
            "team_id": str(payload.team_id),
            "starter_player_id": starter_id,
            "substitute_player_id": sub_id,
            "played_full_set": bool(payload.played_full_set),
            "credit_player_id": credit_player_id,
        }
        sub_row = await _persist_match_substitution_row(db, sub_entry)
        if sub_row and sub_row.get("id") is not None:
            sub_entry["substitution_id"] = str(sub_row["id"])

        ACTIVE_MATCH_SUBSTITUTIONS.setdefault(str(payload.match_id), []).append(sub_entry)

        if payload.update_lineup:
            await _swap_player_in_lineup(db, str(payload.game_id), str(payload.team_id), starter_id, sub_id)

        action_id = await _resolve_action_id(
            db=db,
            chat_id=chat_id,
            action_id=None,
            action_type="substitution",
            extra_payload={},
        )
        log_row = {
            "chat_id": chat_id,
            "game_id": payload.game_id,
            "match_id": payload.match_id,
            "action_id": action_id,
            "player_id": credit_player_id,
            "details": {
                "action_type": "substitution",
                **sub_entry,
            },
        }
        log_res = await _db(lambda: db.table("game_action_logs").insert(log_row).execute())
        log_rows = getattr(log_res, "data", None) or []

        return {
            "success": True,
            "substitution": sub_entry,
            "log": log_rows[0] if log_rows else log_row,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error recording match substitution: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to record substitution: {e}")
