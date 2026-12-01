from __future__ import annotations

import logging
import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from backend.core.auth import get_current_user, is_superuser, verify_chat_admin
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway
from backend.modules.signups.helpers import (
    cache_tg_name,
    check_game_admin,
    resolve_player_identity_key,
    run_db,
)
from backend.modules.signups.schemas import PlayerCreateOrUpdateSchema

router = APIRouter()
logger = logging.getLogger(__name__)

_UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)


def _is_uuid(value: Any) -> bool:
    return isinstance(value, str) and bool(_UUID_RE.match(value.strip()))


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


def _attach_identity_key(player: dict[str, Any]) -> dict[str, Any]:
    item = dict(player)
    key = resolve_player_identity_key(item)
    if key:
        item.setdefault("identity_key", key)
        if item.get("id") is None and _is_uuid(key):
            item["id"] = key
    return item


async def _find_player_record(db, player_ref: str, chat_id: Any = None) -> dict[str, Any] | None:
    ref = str(player_ref or "").strip()
    if not ref:
        return None

    if _is_uuid(ref):
        res = await run_db(lambda: db.table("players").select("*").eq("id", ref).limit(1).execute())
        if res.data:
            return res.data[0]

    tg_ref = _to_int_or_none(ref)
    if tg_ref is not None:
        chat_int = _to_int_or_none(chat_id)
        if chat_int is not None:
            by_chat = await run_db(
                lambda: db.table("players")
                .select("*")
                .eq("telegram_id", tg_ref)
                .eq("chat_id", chat_int)
                .limit(1)
                .execute()
            )
            if by_chat.data:
                return by_chat.data[0]
        by_tg = await run_db(
            lambda: db.table("players").select("*").eq("telegram_id", tg_ref).limit(1).execute()
        )
        if by_tg.data:
            return by_tg.data[0]

    return None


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
        players = [_attach_identity_key(p) for p in (res.data or [])]
        if search and search.strip():
            q = search.strip().lower()
            players = [
                p for p in players
                if q in str(p.get("name") or "").lower()
                or q in str(p.get("telegram_username") or "").lower()
                or q in str(p.get("telegram_id") or "")
                or q in str(p.get("identity_key") or "").lower()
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
        if res.data:
            saved = _attach_identity_key(res.data[0])
        elif tg_id_int is not None:
            refetched = await _find_player_record(db, str(tg_id_int), chat_id_int)
            saved = _attach_identity_key(
                refetched
                or {
                    "chat_id": insert_data["chat_id"],
                    "name": clean_name,
                    "gender": payload.gender,
                    "telegram_id": tg_id_int,
                    "telegram_username": insert_data["telegram_username"],
                }
            )
        else:
            raise HTTPException(status_code=500, detail="Не удалось сохранить игрока в базу")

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
        current_row = await _find_player_record(db, player_id, payload.chat_id)
        if not current_row:
            raise HTTPException(status_code=404, detail="Игрок не найден")

        resolved_id = resolve_player_identity_key(current_row) or str(player_id)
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
                .select("id, telegram_id")
                .eq("telegram_id", tg_id_int)
                .eq("chat_id", target_chat_id)
                .execute()
            )
            has_other_dup = any(
                (resolve_player_identity_key(row) or str(row.get("id"))) != resolved_id
                for row in (dup.data or [])
            )
            if has_other_dup:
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

        if current_row.get("id") is not None:
            res = await run_db(
                lambda: db.table("players").update(update_data).eq("id", current_row["id"]).execute()
            )
        else:
            existing_tg = _to_int_or_none(current_row.get("telegram_id"))
            if existing_tg is None:
                raise HTTPException(status_code=404, detail="Игрок не найден")
            res = await run_db(
                lambda: db.table("players").update(update_data).eq("telegram_id", existing_tg).execute()
            )

        if res.data:
            saved = _attach_identity_key(res.data[0])
        else:
            saved = _attach_identity_key({**current_row, **update_data})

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
        current_row = await _find_player_record(db, player_id)
        if not current_row:
            raise HTTPException(status_code=404, detail="Игрок не найден")
        chat_id = current_row.get("chat_id")

        await _ensure_player_admin(db, user_id, game_id, chat_id)

        if current_row.get("id") is not None:
            await run_db(lambda: db.table("players").delete().eq("id", current_row["id"]).execute())
        else:
            existing_tg = _to_int_or_none(current_row.get("telegram_id"))
            if existing_tg is not None:
                await run_db(
                    lambda: db.table("players").delete().eq("telegram_id", existing_tg).execute()
                )
        return {"success": True}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error deleting player %s: %s", player_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")