from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.core.auth import CurrentUser, get_current_user
from backend.core.errors import AppError
from backend.core.permissions import resolve_access_context
from backend.modules.players.schemas import PlayerCreateSchema, PlayerUpdateSchema
from backend.modules.players.service import PlayersService

router = APIRouter(prefix="/api/players", tags=["players"])
service = PlayersService()


@router.get("")
async def list_players(
    chat_id: int | None = Query(default=None),
    _: CurrentUser = Depends(get_current_user),
):
    return {"players": await service.list_players(chat_id=chat_id)}


@router.get("/me")
async def get_me(
    chat_id: int | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
):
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

    role = None
    group_role = None
    if chat_id is not None:
        access = await resolve_access_context(user, chat_id)
        role = access.role
        group_role = {
            "chat_id": access.chat_id,
            "user_id": access.user_id,
            "role": access.role,
            "status": access.tg_status,
            "is_owner": access.is_owner,
            "is_admin": access.is_admin,
            "is_stats": access.is_stats,
        }

    return {
        "id": user.id,
        "username": user.username,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "is_superuser": user.is_superuser,
        "player": player,
        "role": role,
        "group_role": group_role,
    }


@router.post("")
async def create_player(
    payload: PlayerCreateSchema,
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {"success": True, "player": await service.create_player(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.patch("/{player_id}")
async def update_player(
    player_id: str,
    payload: PlayerUpdateSchema,
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {"success": True, "player": await service.update_player(player_id, payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.delete("/{player_id}")
async def delete_player(
    player_id: str,
    chat_id: int | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        deleter = getattr(service, "delete_player", None)
        if callable(deleter):
            await deleter(player_id, user, chat_id=chat_id)
        else:
            await service.update_player(
                player_id,
                PlayerUpdateSchema(chat_id=chat_id, is_active=False),
                user,
            )
        return {"success": True}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/ratings")
async def list_ratings(
    chat_id: int = Query(...),
    _: CurrentUser = Depends(get_current_user),
):
    return {"ratings": await service.list_ratings(chat_id=chat_id)}