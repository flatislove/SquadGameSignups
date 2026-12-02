from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.core.auth import CurrentUser, get_current_user
from backend.core.errors import AppError
from backend.modules.matches.schemas import (
    ActionLogCreateSchema,
    LineupAssignSchema,
    MatchCreateSchema,
    MatchScoreUpdateSchema,
    SubstitutionCreateSchema,
    TeamCreateSchema,
)
from backend.modules.matches.service import MatchesService

router = APIRouter(prefix="/api/matches", tags=["matches"])
service = MatchesService()


@router.get("/{game_id}/state")
async def get_match_state(game_id: str, _: CurrentUser = Depends(get_current_user)):
    try:
        return await service.get_state(game_id)
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/teams")
async def create_team(
    payload: TeamCreateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {"success": True, "team": await service.create_team(payload, user, allow_closed_edit=allow_closed_edit)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/lineups")
async def assign_lineup(
    payload: LineupAssignSchema,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {
            "success": True,
            "lineup": await service.assign_lineup(payload, user, allow_closed_edit=allow_closed_edit),
        }
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("")
async def create_match(
    payload: MatchCreateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {"success": True, "match": await service.create_match(payload, user, allow_closed_edit=allow_closed_edit)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.patch("/{match_id}/score")
async def update_score(
    match_id: str,
    payload: MatchScoreUpdateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {
            "success": True,
            "match": await service.update_score(match_id, payload, user, allow_closed_edit=allow_closed_edit),
        }
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/substitutions")
async def create_substitution(
    payload: SubstitutionCreateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {
            "success": True,
            "substitution": await service.create_substitution(payload, user, allow_closed_edit=allow_closed_edit),
        }
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/logs")
async def log_action(
    payload: ActionLogCreateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {"success": True, "log": await service.log_action(payload, user, allow_closed_edit=allow_closed_edit)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/logs/undo")
async def undo_last_action(
    game_id: str = Query(...),
    match_id: str | None = Query(default=None),
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        res = await service.undo_last_action(game_id=game_id, match_id=match_id, user=user, allow_closed_edit=allow_closed_edit)
        return {"success": True, **res}
    except AppError as exc:
        raise exc.to_http() from exc