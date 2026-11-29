import logging

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from backend.core.auth import get_current_user, verify_chat_admin
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway

router = APIRouter(prefix="/api/venues", tags=["venues"])
logger = logging.getLogger(__name__)


class VenueCreateSchema(BaseModel):
    chat_id: int
    name: str = Field(..., min_length=1)
    map_link: str | None = None
    map_url: str | None = None
    address: str | None = None


class VenueUpdateSchema(BaseModel):
    name: str | None = None
    map_link: str | None = None
    map_url: str | None = None
    address: str | None = None
    chat_id: int | None = None


async def _ensure_chat_admin(chat_id: int, user_id: int | None) -> None:
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User ID is missing",
        )
    bot = getattr(telegram_gateway, "_bot", None)
    if not bot:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Telegram bot not initialized",
        )
    is_admin = await verify_chat_admin(bot, int(chat_id), int(user_id))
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
    return (map_link or map_url or address or "").strip()


@router.get("")
async def get_venues(chat_id: int | None = None, user: dict = Depends(get_current_user)):
    """Returns venues list."""
    db = get_db()
    try:
        query = db.table("venues").select("*")
        if chat_id is not None:
            query = query.eq("chat_id", chat_id)
        res = query.order("name").execute()
        return res.data or []
    except Exception as e:
        logger.error("Error fetching venues: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("")
async def create_venue(payload: VenueCreateSchema, user: dict = Depends(get_current_user)):
    """Create a new venue."""
    user_id = user.get("id")
    await _ensure_chat_admin(payload.chat_id, user_id)

    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="name is required")

    resolved_link = _resolve_map_link(payload.map_link, payload.map_url, payload.address)
    if not resolved_link:
        raise HTTPException(status_code=422, detail="map_link is required")

    db = get_db()
    try:
        insert_data = {
            "chat_id": payload.chat_id,
            "name": clean_name,
            "map_link": resolved_link,
        }
        res = db.table("venues").insert(insert_data).execute()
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
    user_id = user.get("id")
    db = get_db()
    try:
        v_res = db.table("venues").select("chat_id").eq("id", venue_id).execute()
        if not v_res.data:
            raise HTTPException(status_code=404, detail="Venue not found")

        venue_chat_id = v_res.data[0].get("chat_id")
        if venue_chat_id is not None:
            await _ensure_chat_admin(int(venue_chat_id), user_id)

        if payload.chat_id is not None and int(payload.chat_id) != int(venue_chat_id or 0):
            await _ensure_chat_admin(int(payload.chat_id), user_id)

        raw_update = payload.model_dump(exclude_unset=True)
        resolved_link = _resolve_map_link(
            raw_update.get("map_link"),
            raw_update.get("map_url"),
            raw_update.get("address"),
        )
        raw_update.pop("map_url", None)
        raw_update.pop("address", None)

        if (
            "map_link" in payload.model_fields_set
            or "map_url" in payload.model_fields_set
            or "address" in payload.model_fields_set
        ):
            if resolved_link:
                raw_update["map_link"] = resolved_link
            else:
                raw_update.pop("map_link", None)

        if "name" in raw_update:
            if not isinstance(raw_update["name"], str) or not raw_update["name"].strip():
                raise HTTPException(status_code=422, detail="name cannot be empty")
            raw_update["name"] = raw_update["name"].strip()

        update_data = {k: v for k, v in raw_update.items() if v is not None}
        if not update_data:
            raise HTTPException(status_code=400, detail="No update data provided")

        res = db.table("venues").update(update_data).eq("id", venue_id).execute()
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
    user_id = user.get("id")
    db = get_db()
    try:
        v_res = db.table("venues").select("chat_id").eq("id", venue_id).execute()
        if not v_res.data:
            raise HTTPException(status_code=404, detail="Venue not found")

        venue_chat_id = v_res.data[0].get("chat_id")
        if venue_chat_id is not None:
            await _ensure_chat_admin(int(venue_chat_id), user_id)

        res = db.table("venues").delete().eq("id", venue_id).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Venue not found")
        return {"success": True}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error deleting venue %s: %s", venue_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")