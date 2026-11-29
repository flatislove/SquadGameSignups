import logging
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from backend.core.auth import get_current_user, verify_chat_admin
from backend.core.config import settings
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway

router = APIRouter(prefix="/api/games", tags=["games"])
logger = logging.getLogger(__name__)


class GameCreateSchema(BaseModel):
    chat_id: int
    date: str
    time: str | None = None
    start_time: str | None = None
    end_time: str
    publish_time: str = "now"
    venue_id: str | None = None
    cost: float | str = 0
    price: float | str | None = None
    max_players: int | None = None
    player_limit: int | None = None
    name: str | None = None
    organizer_name: str | None = None
    org_payment: str | None = None
    payment_details: str | None = None


def _parse_price(raw_price: float | str) -> float:
    if isinstance(raw_price, (int, float)):
        value = float(raw_price)
    else:
        cleaned = "".join(ch for ch in raw_price.replace(",", ".") if ch.isdigit() or ch == ".")
        value = float(cleaned) if cleaned else 0.0
    if value < 0:
        raise HTTPException(status_code=422, detail="Price must be non-negative")
    return round(value, 2)


@router.post("/create")
async def create_game(payload: GameCreateSchema, user: dict = Depends(get_current_user)):
    user_id = user.get("id")

    if not telegram_gateway._bot:
        raise HTTPException(status_code=500, detail="Telegram bot not initialized")

    is_admin = await verify_chat_admin(telegram_gateway._bot, payload.chat_id, user_id)
    if not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User is not an administrator in this group",
        )

    resolved_start_time = (payload.start_time or payload.time or "").strip()
    if not resolved_start_time:
        raise HTTPException(status_code=422, detail="start_time is required")

    resolved_price = _parse_price(payload.price if payload.price is not None else payload.cost)
    resolved_limit = (
        payload.player_limit
        if payload.player_limit is not None
        else (payload.max_players or settings.DEFAULT_PLAYER_LIMIT)
    )
    resolved_organizer = (
        payload.organizer_name if payload.organizer_name is not None else (payload.name or "")
    ).strip()
    resolved_payment = (
        payload.payment_details if payload.payment_details is not None else (payload.org_payment or "")
    ).strip()

    db = get_db()

    try:
        venue_id = payload.venue_id
        venue_name = ""
        venue_map_link = ""

        if venue_id:
            venue_res = (
                db.table("venues")
                .select("id, chat_id, name, map_link")
                .eq("id", venue_id)
                .execute()
            )
            if venue_res.data:
                venue = venue_res.data[0]
                if venue.get("chat_id") and int(venue["chat_id"]) != int(payload.chat_id):
                    raise HTTPException(
                        status_code=400,
                        detail="Выбранная площадка принадлежит другому чату",
                    )
                venue_name = venue.get("name") or ""
                venue_map_link = venue.get("map_link") or ""

        game_insert = {
            "chat_id": payload.chat_id,
            "venue_id": venue_id,
            "date": payload.date,
            "start_time": resolved_start_time,
            "end_time": payload.end_time,
            "price": resolved_price,
            "player_limit": resolved_limit,
            "organizer_name": resolved_organizer,
            "payment_details": resolved_payment,
            "status": "active",
        }

        res = db.table("games").insert(game_insert).execute()
        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to save game in database")

        created_game = res.data[0]
        game_id = created_game["id"]

        if payload.publish_time == "now":
            announcement_payload = {
                **created_game,
                "venue_name": venue_name,
                "map_link": venue_map_link,
            }
            msg_id = await telegram_gateway.send_game_announcement(
                chat_id=payload.chat_id,
                game_id=game_id,
                game_data=announcement_payload,
                bot_username=settings.BOT_USERNAME,
            )
            if msg_id:
                db.table("games").update({"announcement_message_id": msg_id}).eq("id", game_id).execute()

        return {"success": True, "game_id": game_id}

    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error creating game: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/latest")
async def get_latest_game():
    db = get_db()
    try:
        res = (
            db.table("games")
            .select("*")
            .eq("status", "active")
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        if not res.data:
            raise HTTPException(status_code=404, detail="No active games found")
        return res.data[0]
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error fetching latest game: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{game_id}")
async def get_game(game_id: str):
    db = get_db()
    try:
        res = db.table("games").select("*").eq("id", game_id).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Game not found")
        return res.data[0]
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error fetching game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")