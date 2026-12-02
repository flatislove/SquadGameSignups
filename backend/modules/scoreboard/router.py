from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status

from backend.core.auth import CurrentUser, get_current_user
from backend.core.config import settings
from backend.core.errors import AppError
from backend.modules.scoreboard.schemas import (
    ScoreboardBindSchema,
    ScoreboardHeartbeatSchema,
    ScoreboardRegisterSchema,
)
from backend.modules.scoreboard.service import ScoreboardService

router = APIRouter(prefix="/api/scoreboard", tags=["scoreboard"])
service = ScoreboardService()


def _check_token(x_scoreboard_token: str | None) -> None:
    if settings.SCOREBOARD_API_TOKEN and x_scoreboard_token != settings.SCOREBOARD_API_TOKEN:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid scoreboard token")


@router.get("/devices")
async def list_devices(
    active_game_id: str | None = Query(default=None),
    _: CurrentUser = Depends(get_current_user),
):
    return {"scoreboards": await service.list_devices(active_game_id=active_game_id)}


@router.post("/devices/register", status_code=status.HTTP_201_CREATED)
async def register_device(
    payload: ScoreboardRegisterSchema,
    x_scoreboard_token: str | None = Header(default=None),
):
    _check_token(x_scoreboard_token)
    try:
        return {"success": True, "scoreboard": await service.register_device(payload)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/heartbeat")
async def heartbeat(
    payload: ScoreboardHeartbeatSchema,
    x_scoreboard_token: str | None = Header(default=None),
):
    _check_token(x_scoreboard_token)
    try:
        return {"success": True, "scoreboard": await service.heartbeat(payload.scoreboard_id)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/bind")
async def bind_game(payload: ScoreboardBindSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "scoreboard": await service.bind_game(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/state")
async def get_state(
    game_id: str | None = Query(default=None),
    scoreboard_id: str | None = Query(default=None),
    x_scoreboard_token: str | None = Header(default=None),
):
    _check_token(x_scoreboard_token)
    try:
        return await service.get_state(game_id=game_id, scoreboard_id=scoreboard_id)
    except AppError as exc:
        raise exc.to_http() from exc