from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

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


class MatchPatchSchema(BaseModel):
    title: str | None = None
    score: str | None = None
    match_order: int | None = Field(default=None, ge=1)
    set_number: int | None = Field(default=None, ge=1)
    team_a_score: int | None = Field(default=None, ge=0)
    team_b_score: int | None = Field(default=None, ge=0)
    show_score_on_screen: bool | None = None
    match_status: str | None = None


class ActionLogPatchSchema(BaseModel):
    action_id: str | None = None
    player_id: str | None = None
    details: dict | None = None


@router.get("/{game_id}/state")
async def get_match_state(game_id: str, _: CurrentUser = Depends(get_current_user)):
    try:
        return await service.get_state(game_id)
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/by-game/{game_id}")
async def list_matches_by_game(game_id: str, _: CurrentUser = Depends(get_current_user)):
    try:
        state = await service.get_state(game_id)
        return {"matches": state.get("matches", [])}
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


@router.patch("/{match_id}")
async def update_match(
    match_id: str,
    payload: MatchPatchSchema,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        updated = await service.update_match(
            match_id=match_id,
            payload=payload.model_dump(exclude_unset=True),
            user=user,
            allow_closed_edit=allow_closed_edit,
        )
        return {"success": True, "match": updated}
    except AppError as exc:
        raise exc.to_http() from exc


@router.delete("/{match_id}")
async def delete_match(
    match_id: str,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        await service.delete_match(match_id=match_id, user=user, allow_closed_edit=allow_closed_edit)
        return {"success": True}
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


@router.patch("/logs/{log_id}")
async def update_action_log(
    log_id: str,
    payload: ActionLogPatchSchema,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        updated = await service.update_action_log(
            log_id=log_id,
            payload=payload.model_dump(exclude_unset=True),
            user=user,
            allow_closed_edit=allow_closed_edit,
        )
        return {"success": True, "log": updated}
    except AppError as exc:
        raise exc.to_http() from exc


@router.delete("/logs/{log_id}")
async def delete_action_log(
    log_id: str,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        await service.delete_action_log(log_id=log_id, user=user, allow_closed_edit=allow_closed_edit)
        return {"success": True}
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