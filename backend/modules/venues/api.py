from __future__ import annotations

import asyncio
import logging
from typing import Any, Callable, TypeVar

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from backend.core.auth import get_current_user, is_superuser, verify_chat_admin
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway

router = APIRouter(prefix="/api/venues", tags=["venues"])
logger = logging.getLogger(__name__)

T = TypeVar("T")


class VenueCreateSchema(BaseModel):
    chat_id: int
    name: str = Field(..., min_length=1, max_length=256)
    map_link: str | None = Field(default=None, max_length=1024)
    map_url: str | None = Field(default=None, max_length=1024)
    address: str | None = Field(default=None, max_length=512)


class VenueUpdateSchema(BaseModel):
    name: str | None = Field(default=None, max_length=256)
    map_link: str | None = Field(default=None, max_length=1024)
    map_url: str | None = Field(default=None, max_length=1024)
    address: str | None = Field(default=None, max_length=512)
    chat_id: int | None = None


def _to_int_or_none(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


async def _run_db(fn: Callable[[], T]) -> T:
    return await asyncio.to_thread(fn)


async def _ensure_chat_admin(chat_id: int, user_id: Any) -> None:
    uid = _to_int_or_none(user_id)
    if uid is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User ID is missing",
        )
    if is_superuser(uid):
        return

    cid = _to_int_or_none(chat_id)
    if cid is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid chat_id",
        )

    bot = getattr(telegram_gateway, "_bot", None)
    if not bot:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Telegram bot not initialized",
        )
    is_admin = await verify_chat_admin(bot, cid, uid)
    if not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User is not an administrator in this group",
        )


def _resolve_map_link(
    map_link: str | None,
    map_url: str | None,
    address: str | None,
) -> str:
    for candidate in (map_link, map_url, address):
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()
    return ""


@router.get("")
async def get_venues(chat_id: int | None = None, user: dict = Depends(get_current_user)):
    """Returns venues list."""
    db = get_db()
    cid = _to_int_or_none(chat_id)
    try:
        def _query():
            q = db.table("venues").select("*")
            if cid is not None:
                q = q.eq("chat_id", cid)
            return q.order("name").execute()

        res = await _run_db(_query)
        return res.data or []
    except Exception as e:
        logger.error("Error fetching venues: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("")
async def create_venue(payload: VenueCreateSchema, user: dict = Depends(get_current_user)):
    """Create a new venue."""
    cid = _to_int_or_none(payload.chat_id)
    if cid is None:
        raise HTTPException(status_code=422, detail="chat_id must be an integer")

    await _ensure_chat_admin(cid, user.get("id"))

    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="name is required")

    resolved_link = _resolve_map_link(payload.map_link, payload.map_url, payload.address)
    if not resolved_link:
        raise HTTPException(status_code=422, detail="map_link is required")

    db = get_db()
    try:
        insert_data = {
            "chat_id": cid,
            "name": clean_name,
            "map_link": resolved_link,
        }
        res = await _run_db(lambda: db.table("venues").insert(insert_data).execute())
        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to create venue")
        return {"success": True, "venue": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error creating venue: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/{venue_id}")
async def update_venue(
    venue_id: str,
    payload: VenueUpdateSchema,
    user: dict = Depends(get_current_user),
):
    """Update venue details."""
    db = get_db()
    try:
        v_res = await _run_db(
            lambda: db.table("venues").select("chat_id").eq("id", venue_id).execute()
        )
        if not v_res.data:
            raise HTTPException(status_code=404, detail="Venue not found")

        venue_chat_id = _to_int_or_none(v_res.data[0].get("chat_id"))
        if venue_chat_id is not None:
            await _ensure_chat_admin(venue_chat_id, user.get("id"))

        target_chat_id = _to_int_or_none(payload.chat_id) if payload.chat_id is not None else None
        if target_chat_id is not None and target_chat_id != venue_chat_id:
            await _ensure_chat_admin(target_chat_id, user.get("id"))

        raw_update = payload.model_dump(exclude_unset=True)
        resolved_link = _resolve_map_link(
            raw_update.get("map_link"),
            raw_update.get("map_url"),
            raw_update.get("address"),
        )
        raw_update.pop("map_url", None)
        raw_update.pop("address", None)

        if resolved_link:
            raw_update["map_link"] = resolved_link
        else:
            raw_update.pop("map_link", None)

        if "name" in raw_update:
            if not isinstance(raw_update["name"], str) or not raw_update["name"].strip():
                raise HTTPException(status_code=422, detail="name cannot be empty")
            raw_update["name"] = raw_update["name"].strip()

        if "chat_id" in raw_update:
            if target_chat_id is None:
                raise HTTPException(status_code=422, detail="chat_id must be an integer")
            raw_update["chat_id"] = target_chat_id

        update_data = {k: v for k, v in raw_update.items() if v is not None}
        if not update_data:
            raise HTTPException(status_code=400, detail="No update data provided")

        res = await _run_db(
            lambda: db.table("venues").update(update_data).eq("id", venue_id).execute()
        )
        if not res.data:
            raise HTTPException(status_code=404, detail="Venue not found")
        return {"success": True, "venue": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error updating venue %s: %s", venue_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/{venue_id}")
async def delete_venue(venue_id: str, user: dict = Depends(get_current_user)):
    """Delete venue."""
    db = get_db()
    try:
        v_res = await _run_db(
            lambda: db.table("venues").select("chat_id").eq("id", venue_id).execute()
        )
        if not v_res.data:
            raise HTTPException(status_code=404, detail="Venue not found")

        venue_chat_id = _to_int_or_none(v_res.data[0].get("chat_id"))
        if venue_chat_id is not None:
            await _ensure_chat_admin(venue_chat_id, user.get("id"))

        res = await _run_db(
            lambda: db.table("venues").delete().eq("id", venue_id).execute()
        )
        if not res.data:
            raise HTTPException(status_code=404, detail="Venue not found")
        return {"success": True}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error deleting venue %s: %s", venue_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")