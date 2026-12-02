from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.core.auth import CurrentUser, get_current_user
from backend.core.errors import AppError
from backend.modules.groups.schemas import GroupUpsertSchema, VenueCreateSchema
from backend.modules.groups.service import GroupsService

router = APIRouter(prefix="/api/groups", tags=["groups"])
service = GroupsService()


@router.get("")
async def list_groups(_: CurrentUser = Depends(get_current_user)):
    return {"groups": await service.list_groups()}


@router.post("")
async def upsert_group(payload: GroupUpsertSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "group": await service.upsert_group(payload, user)}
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