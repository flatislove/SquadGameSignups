from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends, Query

from backend.core.auth import CurrentUser, get_current_user
from backend.core.errors import AppError
from backend.modules.groups.repo import GroupsRepo
from backend.modules.groups.schemas import (
    ActivityCreateSchema,
    ActivityUpdateSchema,
    GroupUpsertSchema,
    VenueCreateSchema,
    VenueUpdateSchema,
)
from backend.modules.groups.service import GroupsService

router = APIRouter(prefix="/api/groups", tags=["groups"])
service = GroupsService()
repo = GroupsRepo()


@router.get("")
async def list_groups(_: CurrentUser = Depends(get_current_user)):
    return {"groups": await service.list_groups()}


@router.post("")
async def upsert_group(payload: GroupUpsertSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "group": await service.upsert_group(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/settings/defaults")
async def get_default_group_settings(_: CurrentUser = Depends(get_current_user)):
    getter = getattr(service, "get_default_settings", None)
    defaults = getter() if callable(getter) else repo.get_default_group_settings()
    return {"settings": defaults}


@router.get("/{chat_id}/settings")
async def get_group_settings(chat_id: int, _: CurrentUser = Depends(get_current_user)):
    try:
        getter = getattr(service, "get_group_settings", None)
        if callable(getter):
            settings_data = await getter(chat_id)
        else:
            group = await repo.get_group(chat_id)
            raw = group.get("settings") if group and isinstance(group.get("settings"), dict) else {}
            settings_data = {**repo.get_default_group_settings(), **raw}
        return {"chat_id": chat_id, "settings": settings_data}
    except AppError as exc:
        raise exc.to_http() from exc


@router.patch("/{chat_id}/settings")
async def update_group_settings(
    chat_id: int,
    payload: dict[str, Any] = Body(...),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        updater = getattr(service, "update_group_settings", None)
        if callable(updater):
            group = await updater(chat_id, payload, user)
        else:
            settings_patch = (
                payload.get("settings")
                if isinstance(payload.get("settings"), dict)
                else payload
            )
            replace = bool(payload.get("replace", False))
            title = payload.get("title") if isinstance(payload.get("title"), str) else None
            group = await repo.update_group_settings(
                chat_id=chat_id,
                settings_patch=settings_patch,
                replace=replace,
                title=title,
            )
        return {"success": True, "group": group}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/venues")
async def list_venues(chat_id: int | None = Query(default=None), _: CurrentUser = Depends(get_current_user)):
    return {"venues": await service.list_venues(chat_id=chat_id)}


@router.post("/venues")
async def create_venue(payload: VenueCreateSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "venue": await service.create_venue(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.patch("/venues/{venue_id}")
async def update_venue(
    venue_id: str,
    payload: VenueUpdateSchema,
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {"success": True, "venue": await service.update_venue(venue_id, payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.delete("/venues/{venue_id}")
async def delete_venue(
    venue_id: str,
    user: CurrentUser = Depends(get_current_user),
):
    try:
        await service.delete_venue(venue_id, user)
        return {"success": True}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/activities")
async def list_activities(chat_id: int | None = Query(default=None), _: CurrentUser = Depends(get_current_user)):
    return {"activities": await service.list_actions(chat_id=chat_id)}


@router.post("/activities")
async def create_activity(payload: ActivityCreateSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "activity": await service.create_action(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.patch("/activities/{activity_id}")
async def update_activity(
    activity_id: str,
    payload: ActivityUpdateSchema,
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {"success": True, "activity": await service.update_action(activity_id, payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.delete("/activities/{activity_id}")
async def delete_activity(
    activity_id: str,
    user: CurrentUser = Depends(get_current_user),
):
    try:
        deleter = getattr(service, "delete_action", None)
        if callable(deleter):
            await deleter(activity_id, user)
        else:
            await service.update_action(activity_id, ActivityUpdateSchema(is_active=False), user)
        return {"success": True}
    except AppError as exc:
        raise exc.to_http() from exc