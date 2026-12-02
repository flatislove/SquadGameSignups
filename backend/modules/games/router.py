from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.core.auth import CurrentUser, get_current_user
from backend.core.errors import AppError
from backend.modules.games.schemas import GameCreateSchema, SignupCreateSchema
from backend.modules.games.service import GamesService

router = APIRouter(prefix="/api/games", tags=["games"])
service = GamesService()


@router.get("")
async def list_games(chat_id: int | None = Query(default=None), _: CurrentUser = Depends(get_current_user)):
    return {"games": await service.list_games(chat_id=chat_id)}


@router.get("/{game_id}")
async def get_game(game_id: str, _: CurrentUser = Depends(get_current_user)):
    try:
        return {"game": await service.get_game(game_id)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("")
async def create_game(payload: GameCreateSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "game": await service.create_game(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/{game_id}/signups")
async def list_signups(game_id: str, _: CurrentUser = Depends(get_current_user)):
    try:
        return {"signups": await service.list_signups(game_id)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/signups")
async def upsert_signup(payload: SignupCreateSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "signup": await service.upsert_signup(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc