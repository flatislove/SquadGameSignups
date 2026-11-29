from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from backend.api.match_common import (
    ACTIVE_MATCH_SUBSTITUTIONS,
    _db,
    _ensure_game_writable,
    _game_chat_id,
    _resolve_action_id,
    _resolve_set_credit_player,
)
from backend.core.auth import get_current_user
from backend.core.db import get_db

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


@router.post("/teams")
async def create_or_update_match_team(
    payload: TeamCreateOrUpdateSchema,
    team_id: str | None = None,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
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
            if not res.data:
                raise HTTPException(status_code=404, detail="Team not found")
        else:
            res = await _db(lambda: db.table("game_teams").insert(data).execute())
            if not res.data:
                raise HTTPException(status_code=500, detail="Failed to save team")

        return {"success": True, "team": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error saving match team: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/lineups")
async def assign_match_lineup(
    payload: LineupAssignSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    try:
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
        if existing.data:
            lineup_id = existing.data[0]["id"]
            res = await _db(
                lambda: db.table("game_lineups")
                .update({"team_id": payload.team_id})
                .eq("id", lineup_id)
                .execute()
            )
        else:
            res = await _db(lambda: db.table("game_lineups").insert(data).execute())

        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to assign lineup")
        return {"success": True, "lineup": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error assigning lineup: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/lineups/replace")
async def replace_match_lineup(
    payload: LineupReplaceSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    try:
        existing = await _db(
            lambda: db.table("game_lineups")
            .select("*")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.old_player_id)
            .execute()
        )
        if not existing.data:
            raise HTTPException(status_code=404, detail="Old player lineup not found")

        old_lineup = existing.data[0]
        team_id = payload.team_id or old_lineup.get("team_id")

        new_existing = await _db(
            lambda: db.table("game_lineups")
            .select("id")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.new_player_id)
            .execute()
        )

        if new_existing.data:
            new_lineup_id = new_existing.data[0]["id"]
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

        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to replace lineup")
        res_updated = await _db(
            lambda: db.table("game_lineups")
            .select("*")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.new_player_id)
            .execute()
        )
        return {"success": True, "lineup": res_updated.data[0] if res_updated.data else res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error replacing lineup: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/substitutions")
async def record_match_substitution(
    payload: MatchSubstitutionSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    game = await _ensure_game_writable(
        db, payload.game_id, user.get("id"), allow_closed_edit=allow_closed_edit
    )
    chat_id = _game_chat_id(game)

    try:
        match_res = await _db(
            lambda: db.table("game_matches")
            .select("id, game_id, match_status")
            .eq("id", payload.match_id)
            .eq("game_id", payload.game_id)
            .execute()
        )
        if not match_res.data:
            raise HTTPException(status_code=404, detail="Match not found in game")

        credit_player_id = _resolve_set_credit_player(
            starter_player_id=str(payload.starter_player_id),
            substitute_player_id=str(payload.substitute_player_id),
            played_full_set=bool(payload.played_full_set),
        )

        sub_entry = {
            "match_id": str(payload.match_id),
            "team_id": str(payload.team_id),
            "starter_player_id": str(payload.starter_player_id),
            "substitute_player_id": str(payload.substitute_player_id),
            "played_full_set": bool(payload.played_full_set),
            "credit_player_id": credit_player_id,
        }
        ACTIVE_MATCH_SUBSTITUTIONS.setdefault(str(payload.match_id), []).append(sub_entry)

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

        return {
            "success": True,
            "substitution": sub_entry,
            "log": log_res.data[0] if log_res.data else log_row,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error recording match substitution: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")