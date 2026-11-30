from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from backend.core.auth import get_current_user, is_superuser, verify_chat_admin
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway
from backend.modules.signups.helpers import cache_tg_name, check_game_admin, run_db
from backend.modules.signups.schemas import PlayerCreateOrUpdateSchema

router = APIRouter()
logger = logging.getLogger(__name__)


def _to_int_or_none(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _normalize_username(value: Any) -> str | None:
    if value is None:
        return None
    cleaned = str(value).strip().lstrip("@")
    return cleaned or None


def _is_unique_violation(exc: Exception) -> bool:
    err_str = str(exc).lower()
    return "23505" in err_str or "duplicate key" in err_str or "unique constraint" in err_str


async def _ensure_player_admin(
    db,
    user_id: int | None,
    game_id: str | None,
    chat_id,
    require_game_exists: bool = False,
) -> None:
    if game_id:
        game_res = await run_db(lambda: db.table("games").select("*").eq("id", game_id).execute())
        if game_res.data:
            if not await check_game_admin(game_res.data[0], user_id):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin rights required")
            return
        if require_game_exists:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Game not found")

    if is_superuser(user_id) or chat_id is None:
        return

    bot = getattr(telegram_gateway, "_bot", None)
    chat_int = _to_int_or_none(chat_id)
    user_int = _to_int_or_none(user_id)
    if not user_int or not bot or chat_int is None or not await verify_chat_admin(bot, chat_int, user_int):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin rights required")


@router.get("/players")
async def list_players(
    chat_id: int | None = None,
    search: str | None = None,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        query = db.table("players").select("*")
        if chat_id is not None:
            query = query.eq("chat_id", chat_id)

        res = await run_db(lambda: query.order("name", desc=False).execute())
        players = res.data or []
        if search and search.strip():
            q = search.strip().lower()
            players = [
                p for p in players
                if q in str(p.get("name") or "").lower()
                or q in str(p.get("telegram_username") or "").lower()
                or q in str(p.get("telegram_id") or "")
            ]
        return {"players": players}
    except Exception as e:
        logger.error("Error listing players: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/players")
async def create_player(payload: PlayerCreateOrUpdateSchema, user: dict = Depends(get_current_user)):
    user_id = user.get("id")
    db = get_db()
    try:
        await _ensure_player_admin(db, user_id, None, payload.chat_id)

        clean_name = payload.name.strip() if isinstance(payload.name, str) else ""
        if not clean_name:
            raise HTTPException(status_code=400, detail="Имя игрока не может быть пустым")

        tg_id_int = _to_int_or_none(payload.telegram_id)
        chat_id_int = _to_int_or_none(payload.chat_id)

        if tg_id_int is not None and chat_id_int is not None:
            existing = await run_db(
                lambda: db.table("players")
                .select("id")
                .eq("telegram_id", tg_id_int)
                .eq("chat_id", chat_id_int)
                .execute()
            )
            if existing.data:
                raise HTTPException(
                    status_code=400,
                    detail="Игрок с таким Telegram ID уже существует в этом чате",
                )

        insert_data = {
            "chat_id": chat_id_int if chat_id_int is not None else payload.chat_id,
            "name": clean_name,
            "gender": payload.gender,
            "telegram_id": tg_id_int,
            "telegram_username": _normalize_username(payload.telegram_username),
        }
        res = await run_db(lambda: db.table("players").insert(insert_data).execute())
        if not res.data:
            raise HTTPException(status_code=500, detail="Не удалось сохранить игрока в базу")

        saved = res.data[0]
        if tg_id_int is not None:
            cache_tg_name(tg_id_int, clean_name)

        return {"success": True, "player": saved}
    except HTTPException:
        raise
    except Exception as e:
        if _is_unique_violation(e):
            raise HTTPException(
                status_code=400,
                detail="Игрок с таким Telegram ID уже существует в этом чате",
            )
        logger.error("Error creating player: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/players/{player_id}")
async def update_player(
    player_id: str,
    payload: PlayerCreateOrUpdateSchema,
    game_id: str | None = None,
    user: dict = Depends(get_current_user),
):
    user_id = user.get("id")
    db = get_db()
    try:
        existing_res = await run_db(
            lambda: db.table("players").select("id, chat_id, name, telegram_id").eq("id", player_id).execute()
        )
        if not existing_res.data:
            raise HTTPException(status_code=404, detail="Игрок не найден")

        current_row = existing_res.data[0]
        current_chat_id = current_row.get("chat_id")
        target_chat_id = payload.chat_id if payload.chat_id is not None else current_chat_id

        await _ensure_player_admin(db, user_id, game_id, current_chat_id)
        cur_chat_int = _to_int_or_none(current_chat_id)
        tgt_chat_int = _to_int_or_none(target_chat_id)
        if payload.chat_id is not None and tgt_chat_int != cur_chat_int:
            await _ensure_player_admin(db, user_id, None, target_chat_id)

        tg_id_int = _to_int_or_none(payload.telegram_id) if payload.telegram_id is not None else None
        if tg_id_int is not None and target_chat_id is not None:
            dup = await run_db(
                lambda: db.table("players")
                .select("id")
                .eq("telegram_id", tg_id_int)
                .eq("chat_id", target_chat_id)
                .neq("id", player_id)
                .execute()
            )
            if dup.data:
                raise HTTPException(
                    status_code=400,
                    detail="Другой игрок в этом чате уже использует этот Telegram ID",
                )

        update_data: dict[str, Any] = {}
        if payload.chat_id is not None:
            update_data["chat_id"] = tgt_chat_int if tgt_chat_int is not None else payload.chat_id
        if payload.name is not None:
            clean_name = payload.name.strip() if isinstance(payload.name, str) else ""
            if not clean_name:
                raise HTTPException(status_code=400, detail="Имя игрока не может быть пустым")
            update_data["name"] = clean_name
        if payload.gender is not None:
            update_data["gender"] = payload.gender
        if payload.telegram_id is not None:
            update_data["telegram_id"] = tg_id_int
        if payload.telegram_username is not None:
            update_data["telegram_username"] = _normalize_username(payload.telegram_username)

        if not update_data:
            raise HTTPException(status_code=400, detail="Нет данных для обновления")

        res = await run_db(lambda: db.table("players").update(update_data).eq("id", player_id).execute())
        if not res.data:
            raise HTTPException(status_code=404, detail="Игрок не найден")

        saved = res.data[0]
        final_tg_id = _to_int_or_none(saved.get("telegram_id"))
        final_name = saved.get("name")
        if final_tg_id is not None and final_name:
            cache_tg_name(final_tg_id, str(final_name))

        return {"success": True, "player": saved}
    except HTTPException:
        raise
    except Exception as e:
        if _is_unique_violation(e):
            raise HTTPException(
                status_code=400,
                detail="Другой игрок в этом чате уже использует этот Telegram ID",
            )
        logger.error("Error updating player %s: %s", player_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/players/{player_id}")
async def delete_player(
    player_id: str,
    game_id: str | None = None,
    user: dict = Depends(get_current_user),
):
    user_id = user.get("id")
    db = get_db()
    try:
        p_res = await run_db(lambda: db.table("players").select("*").eq("id", player_id).execute())
        if not p_res.data:
            raise HTTPException(status_code=404, detail="Игрок не найден")
        chat_id = p_res.data[0].get("chat_id")

        await _ensure_player_admin(db, user_id, game_id, chat_id)

        await run_db(lambda: db.table("players").delete().eq("id", player_id).execute())
        return {"success": True}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error deleting player %s: %s", player_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")