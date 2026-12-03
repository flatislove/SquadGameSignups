from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Body, Depends, Query
from pydantic import BaseModel, Field

from backend.core.auth import CurrentUser, get_current_user
from backend.core.errors import AppError
from backend.modules.games.schemas import GameCreateSchema, SignupCreateSchema
from backend.modules.games.service import AnnouncementsService, GamesService

router = APIRouter(prefix="/api/games", tags=["games"])
service = GamesService()
announcements_service = AnnouncementsService(games_repo=service.repo)


class AnnouncementSaveSchema(BaseModel):
    target_chat_ids: list[int] | None = None
    publish_mode: str = Field(default="immediate")
    publish_at: datetime | None = None
    status: str = Field(default="draft")
    payment_reminders: list[dict[str, Any]] | None = None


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


@router.patch("/{game_id}")
async def update_game(
    game_id: str,
    payload: dict[str, Any] = Body(...),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {"success": True, "game": await service.update_game(game_id, payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/{game_id}/announcement")
async def get_announcement(game_id: str, _: CurrentUser = Depends(get_current_user)):
    try:
        return {"announcement": await announcements_service.get_announcement(game_id)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/{game_id}/announcement")
async def save_announcement(
    game_id: str,
    payload: AnnouncementSaveSchema,
    user: CurrentUser = Depends(get_current_user),
):
    try:
        announcement = await announcements_service.save_announcement(
            game_id=game_id,
            user=user,
            target_chat_ids=payload.target_chat_ids,
            publish_mode=payload.publish_mode,
            publish_at=payload.publish_at,
            status=payload.status,
            payment_reminders=payload.payment_reminders,
        )
        return {"success": True, "announcement": announcement}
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