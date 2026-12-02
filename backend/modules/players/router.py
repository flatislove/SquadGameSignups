from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.core.auth import CurrentUser, get_current_user
from backend.core.errors import AppError
from backend.modules.players.schemas import PlayerCreateSchema
from backend.modules.players.service import PlayersService

router = APIRouter(prefix="/api/players", tags=["players"])
service = PlayersService()


@router.get("")
async def list_players(chat_id: int | None = Query(default=None), _: CurrentUser = Depends(get_current_user)):
    return {"players": await service.list_players(chat_id=chat_id)}


@router.get("/me")
async def get_me(user: CurrentUser = Depends(get_current_user)):
    player = None
    for method_name in ("get_by_telegram_id", "get_player_by_user_id", "get_by_user_id"):
        getter = getattr(service, method_name, None)
        if callable(getter):
            try:
                player = await getter(user.id)
                break
            except AppError:
                player = None
            except Exception:
                break

    return {
        "id": user.id,
        "username": user.username,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "is_superuser": user.is_superuser,
        "player": player,
    }


@router.post("")
async def create_player(payload: PlayerCreateSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "player": await service.create_player(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/ratings")
async def list_ratings(chat_id: int = Query(...), _: CurrentUser = Depends(get_current_user)):
    return {"ratings": await service.list_ratings(chat_id=chat_id)}