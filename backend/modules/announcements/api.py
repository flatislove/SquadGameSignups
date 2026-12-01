from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from backend.core.auth import get_current_user, verify_chat_admin
from backend.core.config import settings
from backend.core.db import get_db
from backend.core.permissions import resolve_access_context
from backend.core.telegram_gateway import telegram_gateway

router = APIRouter(prefix="/api/games", tags=["games"])
logger = logging.getLogger(__name__)


async def _run_db(fn):
    return await asyncio.to_thread(fn)


class PaymentReminderSchema(BaseModel):
    date: str | None = None
    time: str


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
    reminder_text: str | None = None
    payment_reminders: list[PaymentReminderSchema | str] | None = None


class GameUpdateSchema(BaseModel):
    date: str | None = None
    start_time: str | None = None
    end_time: str | None = None
    publish_time: str | None = None
    venue_id: str | None = None
    price: float | str | None = None
    cost: float | str | None = None
    player_limit: int | None = None
    max_players: int | None = None
    organizer_name: str | None = None
    payment_details: str | None = None
    reminder_text: str | None = None
    payment_reminders: list[PaymentReminderSchema | str] | None = None


class GameRemindersUpdateSchema(BaseModel):
    payment_reminders: list[PaymentReminderSchema | str]


def _normalize_payment_reminders(
    raw_reminders: list[PaymentReminderSchema | str] | None,
    default_date: str,
) -> list[dict[str, str]]:
    if not raw_reminders:
        return []

    normalized: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    clean_default_date = (default_date or "").strip()[:10]

    for item in raw_reminders:
        if isinstance(item, PaymentReminderSchema):
            rem_time = (item.time or "").strip()[:5]
            rem_date = ((item.date or "").strip()[:10]) or clean_default_date
        elif isinstance(item, dict):
            rem_time = str(item.get("time") or "").strip()[:5]
            rem_date = (str(item.get("date") or "").strip()[:10]) or clean_default_date
        else:
            raw_str = str(item or "").strip()
            if not raw_str:
                continue
            if "T" in raw_str or " " in raw_str:
                parts = raw_str.replace("T", " ").split(" ")
                rem_date = (parts[0][:10]) or clean_default_date
                rem_time = parts[1][:5] if len(parts) > 1 else ""
            else:
                rem_date = clean_default_date
                rem_time = raw_str[:5]

        if not rem_time:
            continue

        key = (rem_date, rem_time)
        if key in seen:
            continue
        seen.add(key)
        normalized.append({"date": rem_date, "time": rem_time})

    return sorted(normalized, key=lambda r: (r["date"], r["time"]))


def _parse_price(raw_price: float | str) -> float:
    if isinstance(raw_price, bool):
        raise HTTPException(status_code=422, detail="Price must be numeric")
    if isinstance(raw_price, (int, float)):
        value = float(raw_price)
    else:
        cleaned = "".join(ch for ch in str(raw_price).replace(",", ".") if ch.isdigit() or ch == ".")
        value = float(cleaned) if cleaned else 0.0
    if value < 0:
        raise HTTPException(status_code=422, detail="Price must be non-negative")
    return round(value, 2)


def _parse_positive_limit(raw_limit: Any) -> int:
    if raw_limit is None or isinstance(raw_limit, bool):
        raise HTTPException(status_code=422, detail="player_limit must be a positive integer")
    try:
        val = int(str(raw_limit).strip())
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="player_limit must be a positive integer")
    if val <= 0:
        raise HTTPException(status_code=422, detail="player_limit must be positive")
    return val


def _parse_scheduled_publish_at(raw_publish_time: str | None) -> datetime | None:
    cleaned = (raw_publish_time or "").strip()
    if not cleaned or cleaned.lower() in ("now", "immediate", "none", "null"):
        return None
    iso_candidate = cleaned[:-1] + "+00:00" if cleaned.endswith("Z") else cleaned
    try:
        dt = datetime.fromisoformat(iso_candidate)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


async def _ensure_game_admin(db, game_id: str, user: dict) -> tuple[dict[str, Any], int]:
    raw_user_id = user.get("id")
    if raw_user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    user_id = int(raw_user_id)

    res = await _run_db(lambda: db.table("games").select("*").eq("id", game_id).execute())
    if not res.data:
        raise HTTPException(status_code=404, detail="Game not found")

    game = res.data[0]
    chat_id = game.get("chat_id")
    if chat_id is None:
        raise HTTPException(status_code=400, detail="Game has no chat_id")

    ctx = await resolve_access_context(user_id=user_id, chat_id=int(chat_id))
    is_admin = ctx.is_admin or (
        telegram_gateway._bot is not None
        and await verify_chat_admin(telegram_gateway._bot, int(chat_id), user_id)
    )
    if not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User is not an administrator in this group",
        )

    return game, user_id


@router.get("/manage")
async def list_manageable_games(
    chat_id: int | None = Query(default=None),
    user: dict = Depends(get_current_user),
):
    raw_user_id = user.get("id")
    if raw_user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    user_id = int(raw_user_id)

    db = get_db()
    try:
        if chat_id is not None:
            ctx = await resolve_access_context(user_id=user_id, chat_id=int(chat_id))
            is_admin = ctx.is_admin or (
                telegram_gateway._bot is not None
                and await verify_chat_admin(telegram_gateway._bot, int(chat_id), user_id)
            )
            if not is_admin:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="User is not an administrator in this group",
                )
            games_res = await _run_db(
                lambda: db.table("games")
                .select("*")
                .eq("chat_id", int(chat_id))
                .in_("status", ["scheduled", "open", "live"])
                .order("date", desc=False)
                .order("start_time", desc=False)
                .execute()
            )
            games = games_res.data or []
        else:
            roles_res = await _run_db(
                lambda: db.table("chat_user_roles")
                .select("chat_id")
                .eq("user_id", user_id)
                .eq("role", "admin")
                .execute()
            )
            admin_chat_ids = [
                int(r["chat_id"]) for r in (roles_res.data or []) if r.get("chat_id") is not None
            ]
            if not admin_chat_ids:
                return {"games": []}
            games_res = await _run_db(
                lambda: db.table("games")
                .select("*")
                .in_("chat_id", admin_chat_ids)
                .in_("status", ["scheduled", "open", "live"])
                .order("date", desc=False)
                .order("start_time", desc=False)
                .execute()
            )
            games = games_res.data or []

        game_ids = [str(g["id"]) for g in games if g.get("id") is not None]
        sent_by_game: dict[str, list[str]] = {}
        if game_ids:
            ann_res = await _run_db(
                lambda: db.table("announcements")
                .select("game_id, published_messages")
                .in_("game_id", game_ids)
                .execute()
            )
            for row in ann_res.data or []:
                gid = str(row.get("game_id") or "")
                msgs = row.get("published_messages")
                if gid and isinstance(msgs, list):
                    sent_by_game[gid] = [str(m) for m in msgs]

        enriched = []
        for g in games:
            gid = str(g["id"])
            enriched.append({
                **g,
                "published_messages": sent_by_game.get(gid, []),
            })

        return {"games": enriched}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error listing manageable games: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/create")
async def create_game(payload: GameCreateSchema, user: dict = Depends(get_current_user)):
    raw_user_id = user.get("id")
    if raw_user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    user_id = int(raw_user_id)

    if not telegram_gateway._bot:
        raise HTTPException(status_code=500, detail="Telegram bot not initialized")

    ctx = await resolve_access_context(user_id=user_id, chat_id=int(payload.chat_id))
    is_admin = ctx.is_admin or await verify_chat_admin(telegram_gateway._bot, payload.chat_id, user_id)
    if not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User is not an administrator in this group",
        )

    resolved_start_time = (payload.start_time or payload.time or "").strip()
    if not resolved_start_time:
        raise HTTPException(status_code=422, detail="start_time is required")

    resolved_price = _parse_price(payload.price if payload.price is not None else payload.cost)
    raw_limit = (
        payload.player_limit
        if payload.player_limit is not None
        else (payload.max_players if payload.max_players is not None else settings.DEFAULT_PLAYER_LIMIT)
    )
    resolved_limit = _parse_positive_limit(raw_limit)

    resolved_organizer = (
        payload.organizer_name if payload.organizer_name is not None else (payload.name or "")
    ).strip()
    resolved_payment = (
        payload.payment_details if payload.payment_details is not None else (payload.org_payment or "")
    ).strip()
    publish_mode = (payload.publish_time or "now").strip()
    scheduled_dt = _parse_scheduled_publish_at(publish_mode)
    is_scheduled = scheduled_dt is not None and scheduled_dt > datetime.now(timezone.utc)

    db = get_db()

    try:
        venue_id = payload.venue_id
        venue_name = ""
        venue_map_link = ""

        if venue_id:
            venue_res = await _run_db(
                lambda: db.table("venues")
                .select("id, chat_id, name, map_link")
                .eq("id", venue_id)
                .execute()
            )
            if not venue_res.data:
                raise HTTPException(status_code=404, detail="Выбранная площадка не найдена")
            venue = venue_res.data[0]
            if venue.get("chat_id") and int(venue["chat_id"]) != int(payload.chat_id):
                raise HTTPException(
                    status_code=400,
                    detail="Выбранная площадка принадлежит другому чату",
                )
            venue_name = venue.get("name") or ""
            venue_map_link = venue.get("map_link") or ""

        game_insert: dict[str, Any] = {
            "chat_id": payload.chat_id,
            "venue_id": venue_id,
            "date": payload.date,
            "start_time": resolved_start_time,
            "end_time": payload.end_time,
            "price": resolved_price,
            "player_limit": resolved_limit,
            "organizer_name": resolved_organizer,
            "payment_details": resolved_payment,
            "status": "scheduled" if is_scheduled else "open",
        }
        if payload.reminder_text is not None:
            game_insert["reminder_text"] = payload.reminder_text.strip()
        if payload.payment_reminders is not None:
            game_insert["payment_reminders"] = _normalize_payment_reminders(
                payload.payment_reminders, payload.date
            )
        if scheduled_dt is not None:
            game_insert["publish_at"] = scheduled_dt.isoformat()

        res = await _run_db(lambda: db.table("games").insert(game_insert).execute())
        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to save game in database")

        created_game = res.data[0]
        game_id = created_game["id"]
        msg_id: int | None = None
        announcement_sent = False

        if not is_scheduled:
            announcement_payload = {
                **created_game,
                "venue_name": venue_name,
                "map_link": venue_map_link,
            }
            msg_id = await telegram_gateway.send_game_announcement(
                chat_id=payload.chat_id,
                game_id=game_id,
                game_data=announcement_payload,
                bot_username=settings.clean_bot_username,
            )
            if msg_id:
                announcement_sent = True
                await _run_db(
                    lambda: db.table("games")
                    .update({"announcement_message_id": msg_id})
                    .eq("id", game_id)
                    .execute()
                )
            else:
                logger.warning("Announcement message was not sent for game %s", game_id)

        return {
            "success": True,
            "game_id": game_id,
            "status": created_game.get("status", "scheduled" if is_scheduled else "open"),
            "announcement_sent": announcement_sent,
            "announcement_message_id": msg_id,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error creating game: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/{game_id}/reminders")
async def update_game_reminders(
    game_id: str,
    payload: GameRemindersUpdateSchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        game, _ = await _ensure_game_admin(db, game_id, user)
        default_date = str(game.get("date") or "")
        normalized = _normalize_payment_reminders(payload.payment_reminders, default_date)

        upd_res = await _run_db(
            lambda: db.table("games")
            .update({"payment_reminders": normalized})
            .eq("id", game_id)
            .execute()
        )
        updated = upd_res.data[0] if upd_res.data else {**game, "payment_reminders": normalized}
        return {"success": True, "game": updated}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error updating reminders for game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/{game_id}")
async def update_scheduled_game(
    game_id: str,
    payload: GameUpdateSchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        game, _ = await _ensure_game_admin(db, game_id, user)
        if str(game.get("status") or "").lower() != "scheduled":
            raise HTTPException(
                status_code=400,
                detail="Полное редактирование доступно только для запланированных анонсов",
            )

        updates: dict[str, Any] = {}
        target_date = str(payload.date or game.get("date") or "")

        if payload.date is not None:
            updates["date"] = payload.date
        if payload.start_time is not None:
            updates["start_time"] = payload.start_time.strip()
        if payload.end_time is not None:
            updates["end_time"] = payload.end_time.strip()
        if payload.venue_id is not None:
            updates["venue_id"] = payload.venue_id or None
        if payload.price is not None or payload.cost is not None:
            updates["price"] = _parse_price(payload.price if payload.price is not None else payload.cost)
        if payload.player_limit is not None or payload.max_players is not None:
            raw_lim = payload.player_limit if payload.player_limit is not None else payload.max_players
            updates["player_limit"] = _parse_positive_limit(raw_lim)
        if payload.organizer_name is not None:
            updates["organizer_name"] = payload.organizer_name.strip()
        if payload.payment_details is not None:
            updates["payment_details"] = payload.payment_details.strip()
        if payload.reminder_text is not None:
            updates["reminder_text"] = payload.reminder_text.strip() or None
        if payload.payment_reminders is not None:
            updates["payment_reminders"] = _normalize_payment_reminders(
                payload.payment_reminders, target_date
            )
        if payload.publish_time is not None:
            scheduled_dt = _parse_scheduled_publish_at(payload.publish_time)
            if scheduled_dt is not None:
                updates["publish_at"] = scheduled_dt.isoformat()

        if not updates:
            return {"success": True, "game": game}

        upd_res = await _run_db(
            lambda: db.table("games").update(updates).eq("id", game_id).execute()
        )
        updated = upd_res.data[0] if upd_res.data else {**game, **updates}
        return {"success": True, "game": updated}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error updating scheduled game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/{game_id}")
async def delete_scheduled_game(game_id: str, user: dict = Depends(get_current_user)):
    db = get_db()
    try:
        game, _ = await _ensure_game_admin(db, game_id, user)
        if str(game.get("status") or "").lower() != "scheduled":
            raise HTTPException(
                status_code=400,
                detail="Удалять можно только запланированные анонсы",
            )

        await _run_db(lambda: db.table("announcements").delete().eq("game_id", game_id).execute())
        await _run_db(lambda: db.table("games").delete().eq("id", game_id).execute())
        return {"success": True, "deleted_id": game_id}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error deleting scheduled game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/latest")
async def get_latest_game():
    db = get_db()
    try:
        res = await _run_db(
            lambda: db.table("games")
            .select("*")
            .in_("status", ["open", "live", "active"])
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
        res = await _run_db(lambda: db.table("games").select("*").eq("id", game_id).execute())
        if not res.data:
            raise HTTPException(status_code=404, detail="Game not found")
        return res.data[0]
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error fetching game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")