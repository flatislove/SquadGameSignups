from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.core.permissions import resolve_access_context
from backend.modules.gameplay.common import (
    ACTIVE_MATCH_SUBSTITUTIONS,
    VALID_MATCH_STATUSES,
    _db,
    _ensure_game_writable,
    _resolve_set_credit_player,
)
from backend.modules.signups.game_context import enrich_game_metadata

router = APIRouter(tags=["match-lifecycle"])
logger = logging.getLogger(__name__)


class MatchCreateSchema(BaseModel):
    game_id: str
    team_a_id: str
    team_b_id: str
    match_order: int = 1
    set_number: int = 1
    show_score_on_screen: bool = True
    match_status: str = "live"


class EnsureLiveMatchSchema(BaseModel):
    team_a_id: str | None = None
    team_b_id: str | None = None
    show_score_on_screen: bool = True


class MatchScoreUpdateSchema(BaseModel):
    team_a_score: int = Field(ge=0)
    team_b_score: int = Field(ge=0)
    team_a_id: str | None = None
    team_b_id: str | None = None
    match_status: str | None = None
    show_score_on_screen: bool | None = None
    spawn_next_match: bool = True
    next_team_a_id: str | None = None
    next_team_b_id: str | None = None


class MatchFinishSchema(BaseModel):
    team_a_score: int = Field(ge=0)
    team_b_score: int = Field(ge=0)
    spawn_next_match: bool = True
    next_team_a_id: str | None = None
    next_team_b_id: str | None = None
    show_score_on_screen: bool | None = None


class MatchScreenToggleSchema(BaseModel):
    show_score_on_screen: bool


def _game_chat_id(game: dict[str, Any]) -> int | None:
    raw = game.get("chat_id") if game.get("chat_id") is not None else game.get("group_id")
    if raw is None or isinstance(raw, bool):
        return None
    try:
        return int(str(raw).strip())
    except (TypeError, ValueError):
        return None


async def _require_match_stats_access(game_id: str, user: dict[str, Any]) -> None:
    raw_user_id = user.get("id")
    if raw_user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    ctx = await resolve_access_context(user_id=int(raw_user_id), game_id=str(game_id))
    if not ctx.is_stats:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для ведения матча или статистики",
        )


def _build_substitutions_summary(match_id: str) -> list[dict[str, Any]]:
    raw_subs = ACTIVE_MATCH_SUBSTITUTIONS.get(str(match_id), []) or []
    summary: list[dict[str, Any]] = []
    for item in raw_subs:
        starter_id = str(item.get("starter_player_id") or "")
        sub_id = str(item.get("substitute_player_id") or "")
        full_set = bool(item.get("played_full_set", False))
        credit_id = str(
            item.get("credit_player_id")
            or _resolve_set_credit_player(starter_id, sub_id, full_set)
        )
        summary.append({
            "team_id": str(item.get("team_id") or ""),
            "starter_player_id": starter_id,
            "substitute_player_id": sub_id,
            "played_full_set": full_set,
            "credit_player_id": credit_id,
        })
    return summary


async def _finalize_match_substitutions(
    db,
    match_id: str,
    finished_match: dict[str, Any],
) -> dict[str, Any]:
    subs_summary = _build_substitutions_summary(match_id)
    ACTIVE_MATCH_SUBSTITUTIONS.pop(str(match_id), None)

    if not subs_summary:
        return finished_match

    existing_snapshot = finished_match.get("rating_snapshot")
    snapshot_dict = dict(existing_snapshot) if isinstance(existing_snapshot, dict) else {}
    snapshot_dict["substitutions_credit"] = subs_summary

    try:
        updated_res = await _db(
            lambda: db.table("game_matches")
            .update({"rating_snapshot": snapshot_dict})
            .eq("id", match_id)
            .execute()
        )
        if updated_res.data:
            return updated_res.data[0]
    except Exception as exc:
        logger.warning("Failed to persist substitution credit snapshot for match %s: %s", match_id, exc)

    return {**finished_match, "rating_snapshot": snapshot_dict}


async def _create_match_row(
    db,
    game_id: str,
    team_a_id: str,
    team_b_id: str,
    match_order: int = 1,
    set_number: int = 1,
    show_score_on_screen: bool = True,
    match_status: str = "live",
) -> dict[str, Any]:
    normalized_status = str(match_status or "live").strip().lower()
    if normalized_status not in VALID_MATCH_STATUSES:
        raise HTTPException(status_code=422, detail=f"Invalid match_status: {match_status}")

    data: dict[str, Any] = {
        "game_id": game_id,
        "team_a_id": team_a_id,
        "team_b_id": team_b_id,
        "match_order": match_order,
        "set_number": set_number,
        "team_a_score": 0,
        "team_b_score": 0,
        "show_score_on_screen": show_score_on_screen,
        "match_status": normalized_status,
        "finished_at": datetime.now(timezone.utc).isoformat() if normalized_status == "finished" else None,
    }
    res = await _db(lambda: db.table("game_matches").insert(data).execute())
    if not res.data:
        raise HTTPException(status_code=500, detail="Failed to create match")
    created = res.data[0]
    ACTIVE_MATCH_SUBSTITUTIONS[str(created["id"])] = []
    return created


async def _spawn_next_live_match(
    db,
    finished_match: dict[str, Any],
    next_team_a_id: str | None = None,
    next_team_b_id: str | None = None,
    show_score_on_screen: bool | None = None,
) -> dict[str, Any] | None:
    game_id = str(finished_match["game_id"])
    teams_res = await _db(
        lambda: db.table("game_teams").select("id").eq("game_id", game_id).order("created_at").execute()
    )
    team_ids = [str(t["id"]) for t in (teams_res.data or []) if t.get("id") is not None]

    team_a = str(next_team_a_id or finished_match.get("team_a_id") or "")
    team_b = str(next_team_b_id or finished_match.get("team_b_id") or "")
    if not team_a or not team_b or team_a == team_b:
        if len(team_ids) >= 2:
            team_a, team_b = team_ids[0], team_ids[1]
        else:
            return None

    existing_matches = await _db(
        lambda: db.table("game_matches")
        .select("id, match_order, set_number, match_status")
        .eq("game_id", game_id)
        .execute()
    )
    rows = existing_matches.data or []
    max_order = max([int(m.get("match_order") or 0) for m in rows] or [0])
    max_set = max([int(m.get("set_number") or 0) for m in rows] or [0])

    already_open = next(
        (
            m for m in rows
            if str(m.get("match_status") or "").strip().lower() in ("live", "scheduled")
            and int(m.get("match_order") or 0) > int(finished_match.get("match_order") or 0)
        ),
        None,
    )
    if already_open:
        return already_open

    screen_flag = (
        bool(show_score_on_screen)
        if show_score_on_screen is not None
        else bool(finished_match.get("show_score_on_screen", True))
    )

    return await _create_match_row(
        db=db,
        game_id=game_id,
        team_a_id=team_a,
        team_b_id=team_b,
        match_order=max_order + 1,
        set_number=max_set + 1,
        show_score_on_screen=screen_flag,
        match_status="live",
    )


async def _apply_match_completion_side_effects(
    db,
    match_id: str,
    match_row: dict[str, Any],
    spawn_next_match: bool,
    next_team_a_id: str | None,
    next_team_b_id: str | None,
    show_score_on_screen: bool | None,
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    finalized = await _finalize_match_substitutions(db, match_id, match_row)
    next_match = None
    if spawn_next_match:
        next_match = await _spawn_next_live_match(
            db=db,
            finished_match=finalized,
            next_team_a_id=next_team_a_id,
            next_team_b_id=next_team_b_id,
            show_score_on_screen=show_score_on_screen,
        )
    return finalized, next_match


@router.get("/{game_id}/state")
async def get_match_state(
    game_id: str,
    match_id: str | None = Query(default=None),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        game_res = await _db(lambda: db.table("games").select("*").eq("id", game_id).limit(1).execute())
        if not game_res.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Игра не найдена")

        game_row = game_res.data[0]
        chat_id = _game_chat_id(game_row)

        enriched_game, teams_res, matches_res, lineups_res, logs_res = await asyncio.gather(
            enrich_game_metadata(db, game_row),
            _db(lambda: db.table("game_teams").select("*").eq("game_id", game_id).order("created_at").execute()),
            _db(lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()),
            _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute()),
            _db(lambda: db.table("game_action_logs").select("*").eq("game_id", game_id).order("created_at", desc=True).execute()),
        )

        actions: list[dict[str, Any]] = []
        if chat_id is not None:
            actions_res = await _db(
                lambda: db.table("community_actions").select("*").eq("chat_id", chat_id).execute()
            )
            actions = actions_res.data or []

        matches = matches_res.data or []
        logs = logs_res.data or []
        if match_id:
            target_match_id = str(match_id)
            filtered_logs = [
                row for row in logs
                if row.get("match_id") is not None and str(row.get("match_id")) == target_match_id
            ]
            if filtered_logs:
                logs = filtered_logs

        return {
            "success": True,
            "game": enriched_game,
            "teams": teams_res.data or [],
            "matches": matches,
            "lineups": lineups_res.data or [],
            "actions": actions,
            "logs": logs,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error loading match state for game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{game_id}/matches")
async def list_game_matches(
    game_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    game_res = await _db(lambda: db.table("games").select("id").eq("id", game_id).execute())
    if not game_res.data:
        raise HTTPException(status_code=404, detail="Game not found")

    matches_res = await _db(
        lambda: db.table("game_matches")
        .select("*")
        .eq("game_id", game_id)
        .order("match_order")
        .execute()
    )
    matches = matches_res.data or []
    live_matches = [
        m for m in matches if str(m.get("match_status") or "").strip().lower() == "live"
    ]
    return {
        "success": True,
        "matches": matches,
        "live_matches": live_matches,
        "active_match_id": live_matches[-1]["id"] if live_matches else (matches[-1]["id"] if matches else None),
    }


@router.post("/{game_id}/ensure-live")
async def ensure_live_match(
    game_id: str,
    payload: EnsureLiveMatchSchema | None = None,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    await _require_match_stats_access(game_id, user)
    db = get_db()
    await _ensure_game_writable(db, game_id, user.get("id"), allow_closed_edit=allow_closed_edit)

    try:
        matches_res = await _db(
            lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()
        )
        all_matches = matches_res.data or []
        open_matches = [
            m for m in all_matches
            if str(m.get("match_status") or "").strip().lower() in ("live", "scheduled")
        ]
        live_matches = [
            m for m in open_matches if str(m.get("match_status") or "").strip().lower() == "live"
        ]
        if open_matches:
            active = live_matches[-1] if live_matches else open_matches[-1]
            return {
                "success": True,
                "created": False,
                "match": active,
                "live_matches": live_matches,
            }

        teams_res = await _db(
            lambda: db.table("game_teams").select("id").eq("game_id", game_id).order("created_at").execute()
        )
        team_ids = [str(t["id"]) for t in (teams_res.data or []) if t.get("id") is not None]

        req = payload or EnsureLiveMatchSchema()
        team_a = str(req.team_a_id or (team_ids[0] if len(team_ids) >= 1 else ""))
        team_b = str(req.team_b_id or (team_ids[1] if len(team_ids) >= 2 else ""))

        if len(team_ids) < 2 or not team_a or not team_b or team_a == team_b:
            return {
                "success": True,
                "created": False,
                "match": None,
                "live_matches": [],
                "reason": "Two teams are required to start a live match",
            }

        max_order = max([int(m.get("match_order") or 0) for m in all_matches] or [0])
        max_set = max([int(m.get("set_number") or 0) for m in all_matches] or [0])

        created_match = await _create_match_row(
            db=db,
            game_id=game_id,
            team_a_id=team_a,
            team_b_id=team_b,
            match_order=max_order + 1,
            set_number=max_set + 1,
            show_score_on_screen=bool(req.show_score_on_screen),
            match_status="live",
        )
        return {
            "success": True,
            "created": True,
            "match": created_match,
            "live_matches": [created_match],
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error ensuring live match for game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/matches")
async def create_match(
    payload: MatchCreateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    await _require_match_stats_access(payload.game_id, user)
    db = get_db()
    user_id = user.get("id")
    logger.info("POST /api/match/matches payload=%s user_id=%s", payload.model_dump(), user_id)

    if not payload.team_a_id or not payload.team_b_id or payload.team_a_id == payload.team_b_id:
        raise HTTPException(status_code=400, detail="Команды матча должны существовать и различаться")

    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    try:
        teams_check = await _db(
            lambda: db.table("game_teams")
            .select("id")
            .eq("game_id", payload.game_id)
            .in_("id", [payload.team_a_id, payload.team_b_id])
            .execute()
        )
        found_ids = {str(t["id"]) for t in (teams_check.data or [])}
        if str(payload.team_a_id) not in found_ids or str(payload.team_b_id) not in found_ids:
            raise HTTPException(status_code=400, detail="Одна или обе команды не найдены в этой игре")

        created = await _create_match_row(
            db=db,
            game_id=payload.game_id,
            team_a_id=payload.team_a_id,
            team_b_id=payload.team_b_id,
            match_order=payload.match_order,
            set_number=payload.set_number,
            show_score_on_screen=payload.show_score_on_screen,
            match_status=payload.match_status,
        )
        return {"success": True, "match": created}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error creating match: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/matches/{match_id}/screen")
async def toggle_match_screen(
    match_id: str,
    payload: MatchScreenToggleSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        match_res = await _db(lambda: db.table("game_matches").select("*").eq("id", match_id).execute())
        if not match_res.data:
            raise HTTPException(status_code=404, detail="Match not found")
        match_obj = match_res.data[0]
        game_id = str(match_obj["game_id"])

        await _require_match_stats_access(game_id, user)
        await _ensure_game_writable(db, game_id, user.get("id"), allow_closed_edit=allow_closed_edit)

        res = await _db(
            lambda: db.table("game_matches")
            .update({"show_score_on_screen": bool(payload.show_score_on_screen)})
            .eq("id", match_id)
            .execute()
        )
        updated = res.data[0] if res.data else {**match_obj, "show_score_on_screen": bool(payload.show_score_on_screen)}
        return {"success": True, "match": updated}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error toggling match screen for %s: %s", match_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/matches/{match_id}/score")
async def update_match_score(
    match_id: str,
    payload: MatchScoreUpdateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    logger.info("PATCH /api/match/matches/%s/score payload=%s user_id=%s", match_id, payload.model_dump(), user_id)

    try:
        match_res = await _db(lambda: db.table("game_matches").select("*").eq("id", match_id).execute())
        if not match_res.data:
            raise HTTPException(status_code=404, detail="Match not found")
        match_obj = match_res.data[0]
        game_id = str(match_obj.get("game_id"))

        await _require_match_stats_access(game_id, user)
        await _ensure_game_writable(db, game_id, user_id, allow_closed_edit=allow_closed_edit)

        prev_status = str(match_obj.get("match_status") or "").strip().lower()
        update_data: dict[str, Any] = {
            "team_a_score": max(0, payload.team_a_score),
            "team_b_score": max(0, payload.team_b_score),
        }

        if payload.team_a_id is not None or payload.team_b_id is not None:
            next_a = str(payload.team_a_id if payload.team_a_id is not None else match_obj.get("team_a_id") or "")
            next_b = str(payload.team_b_id if payload.team_b_id is not None else match_obj.get("team_b_id") or "")
            if not next_a or not next_b or next_a == next_b:
                raise HTTPException(status_code=400, detail="Команды матча должны существовать и различаться")
            teams_check = await _db(
                lambda: db.table("game_teams")
                .select("id")
                .eq("game_id", game_id)
                .in_("id", [next_a, next_b])
                .execute()
            )
            found_ids = {str(t["id"]) for t in (teams_check.data or [])}
            if next_a not in found_ids or next_b not in found_ids:
                raise HTTPException(status_code=400, detail="Одна или обе команды не найдены в этой игре")
            update_data["team_a_id"] = next_a
            update_data["team_b_id"] = next_b

        if payload.show_score_on_screen is not None:
            update_data["show_score_on_screen"] = bool(payload.show_score_on_screen)

        became_finished = False
        if payload.match_status is not None:
            status_val = payload.match_status.strip().lower()
            if status_val not in VALID_MATCH_STATUSES:
                raise HTTPException(status_code=422, detail=f"Invalid match_status: {payload.match_status}")
            update_data["match_status"] = status_val
            if status_val == "finished":
                became_finished = prev_status != "finished"
                if not match_obj.get("finished_at"):
                    update_data["finished_at"] = datetime.now(timezone.utc).isoformat()
            else:
                update_data["finished_at"] = None

        res = await _db(lambda: db.table("game_matches").update(update_data).eq("id", match_id).execute())
        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to update match score")

        updated_match = res.data[0]
        next_match = None
        if became_finished:
            updated_match, next_match = await _apply_match_completion_side_effects(
                db=db,
                match_id=match_id,
                match_row=updated_match,
                spawn_next_match=payload.spawn_next_match,
                next_team_a_id=payload.next_team_a_id,
                next_team_b_id=payload.next_team_b_id,
                show_score_on_screen=payload.show_score_on_screen,
            )

        return {"success": True, "match": updated_match, "next_match": next_match}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error updating match score for %s: %s", match_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/matches/{match_id}/finish")
async def finish_match(
    match_id: str,
    payload: MatchFinishSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        match_res = await _db(lambda: db.table("game_matches").select("*").eq("id", match_id).execute())
        if not match_res.data:
            raise HTTPException(status_code=404, detail="Match not found")
        match_obj = match_res.data[0]
        game_id = str(match_obj["game_id"])

        await _require_match_stats_access(game_id, user)
        await _ensure_game_writable(db, game_id, user.get("id"), allow_closed_edit=allow_closed_edit)

        current_status = str(match_obj.get("match_status") or "").strip().lower()
        if current_status == "finished":
            raise HTTPException(
                status_code=409,
                detail="Матч уже завершён; создайте новый матч",
            )

        update_data: dict[str, Any] = {
            "team_a_score": max(0, payload.team_a_score),
            "team_b_score": max(0, payload.team_b_score),
            "match_status": "finished",
            "finished_at": match_obj.get("finished_at") or datetime.now(timezone.utc).isoformat(),
        }
        if payload.show_score_on_screen is not None:
            update_data["show_score_on_screen"] = bool(payload.show_score_on_screen)

        res = await _db(lambda: db.table("game_matches").update(update_data).eq("id", match_id).execute())
        finished_match = res.data[0] if res.data else {**match_obj, **update_data}
        finished_match, next_match = await _apply_match_completion_side_effects(
            db=db,
            match_id=match_id,
            match_row=finished_match,
            spawn_next_match=payload.spawn_next_match,
            next_team_a_id=payload.next_team_a_id,
            next_team_b_id=payload.next_team_b_id,
            show_score_on_screen=payload.show_score_on_screen,
        )

        return {"success": True, "match": finished_match, "next_match": next_match}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error finishing match %s: %s", match_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")