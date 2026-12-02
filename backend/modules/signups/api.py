from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.core.permissions import resolve_access_context
from backend.modules.signups.game_context import (
    ensure_game_open_for_signup,
    enrich_game_metadata,
    refund_signup_deposit_if_charged,
    to_int_or_none,
    try_charge_deposit_for_signup,
)
from backend.modules.signups.helpers import (
    check_game_admin,
    enrich_signups,
    find_player_by_telegram,
    game_chat_id,
    game_player_limit,
    normalize_signup_status,
    run_db,
    schedule_background,
    sync_announcement_message,
    to_legacy_signup_status,
)
from backend.modules.signups.schemas import (
    AdminAddSignupSchema,
    AdminRemoveSignupSchema,
    SignupSchema,
    TogglePaySchema,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/signups", tags=["signups"])


class PlayerCreateSchema(BaseModel):
    name: str
    gender: str | None = "male"
    telegram_username: str | None = None
    telegram_id: int | None = None
    chat_id: int | str | None = None


class PlayerUpdateSchema(BaseModel):
    name: str | None = None
    gender: str | None = None
    telegram_username: str | None = None
    telegram_id: int | None = None
    chat_id: int | str | None = None


def _extract_tg_user_id(user: dict[str, Any]) -> int | None:
    raw = user.get("id") if user.get("id") is not None else user.get("telegram_id")
    return to_int_or_none(raw)


async def _assert_chat_admin(tg_user_id: int | None, chat_id: int | str | None) -> None:
    if tg_user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    norm_chat = to_int_or_none(chat_id)
    ctx = await resolve_access_context(user_id=tg_user_id, chat_id=norm_chat)
    if not ctx.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")


def _format_user_display_name(user: dict[str, Any], tg_user_id: int | None) -> str:
    full_name = " ".join(
        part
        for part in (
            str(user.get("first_name") or "").strip(),
            str(user.get("last_name") or "").strip(),
        )
        if part
    ).strip()
    if full_name:
        return full_name
    username = str(user.get("username") or "").strip().lstrip("@")
    if username:
        return f"@{username}"
    if tg_user_id is not None and tg_user_id > 0:
        return f"Игрок #{tg_user_id}"
    return "Участник"


async def _load_game_or_404(db, game_id: str) -> dict[str, Any]:
    gid = (game_id or "").strip()
    if not gid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Некорректный game_id")
    try:
        res = await run_db(lambda: db.table("games").select("*").eq("id", gid).limit(1).execute())
    except Exception as exc:
        logger.warning("Failed to load game %s: %s", gid, exc)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Некорректный идентификатор игры",
        ) from exc

    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Игра не найдена")
    return res.data[0]


async def _get_or_create_player_for_game(
    db,
    *,
    game: dict[str, Any],
    tg_user_id: int | None,
    display_name: str,
    username: str | None = None,
    gender: str = "unknown",
) -> dict[str, Any]:
    chat_id = to_int_or_none(game_chat_id(game))
    if tg_user_id is not None:
        existing = await find_player_by_telegram(db, tg_user_id, chat_id)
        if existing:
            return existing

    payload: dict[str, Any] = {
        "name": display_name,
        "gender": gender,
    }
    if chat_id is not None:
        payload["chat_id"] = chat_id
    if tg_user_id is not None and tg_user_id > 0:
        payload["telegram_id"] = tg_user_id
    if username:
        payload["telegram_username"] = username.strip().lstrip("@")

    created = await run_db(lambda: db.table("players").insert(payload).execute())
    if not created.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Не удалось создать профиль игрока",
        )
    return created.data[0]


async def _rebalance_confirmed_and_reserve(db, game: dict[str, Any], game_id: str) -> None:
    limit = game_player_limit(game)
    if limit <= 0:
        return

    res = await run_db(
        lambda: db.table("signups")
        .select("id, signup_status, created_at")
        .eq("game_id", game_id)
        .order("created_at", desc=False)
        .execute()
    )
    rows = res.data or []
    active_rows = [
        r for r in rows if normalize_signup_status(r.get("signup_status")) in ("confirmed", "reserve")
    ]

    for idx, row in enumerate(active_rows):
        target_status = "confirmed" if idx < limit else "reserve"
        current_status = normalize_signup_status(row.get("signup_status"))
        if current_status != target_status:
            await run_db(
                lambda rid=row["id"], st=target_status: db.table("signups")
                .update({"signup_status": st})
                .eq("id", rid)
                .execute()
            )


@router.get("/players")
async def list_chat_players(
    chat_id: int | str = Query(...),
    user: dict = Depends(get_current_user),
):
    tg_user_id = _extract_tg_user_id(user)
    await _assert_chat_admin(tg_user_id, chat_id)

    norm_chat = to_int_or_none(chat_id)
    if norm_chat is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Некорректный chat_id")

    db = get_db()
    res = await run_db(
        lambda: db.table("players")
        .select("*")
        .eq("chat_id", norm_chat)
        .order("name", desc=False)
        .execute()
    )
    return {"players": res.data or []}


@router.post("/players")
async def create_chat_player(
    payload: PlayerCreateSchema,
    user: dict = Depends(get_current_user),
):
    tg_user_id = _extract_tg_user_id(user)
    await _assert_chat_admin(tg_user_id, payload.chat_id)

    clean_name = (payload.name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Имя игрока обязательно")

    norm_chat = to_int_or_none(payload.chat_id)
    row_data: dict[str, Any] = {
        "name": clean_name,
        "gender": (payload.gender or "male").strip().lower(),
    }
    if norm_chat is not None:
        row_data["chat_id"] = norm_chat
    if payload.telegram_id is not None:
        row_data["telegram_id"] = payload.telegram_id
    if payload.telegram_username:
        row_data["telegram_username"] = payload.telegram_username.strip().lstrip("@") or None

    db = get_db()
    created = await run_db(lambda: db.table("players").insert(row_data).execute())
    if not created.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Не удалось добавить игрока",
        )
    return {"player": created.data[0]}


@router.patch("/players/{player_id}")
async def update_chat_player(
    player_id: str,
    payload: PlayerUpdateSchema,
    user: dict = Depends(get_current_user),
):
    pid = (player_id or "").strip()
    if not pid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Некорректный player_id")

    db = get_db()
    existing = await run_db(lambda: db.table("players").select("*").eq("id", pid).limit(1).execute())
    if not existing.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Игрок не найден")

    player_row = existing.data[0]
    target_chat = payload.chat_id if payload.chat_id is not None else player_row.get("chat_id")
    tg_user_id = _extract_tg_user_id(user)
    await _assert_chat_admin(tg_user_id, target_chat)

    updates: dict[str, Any] = {}
    if payload.name is not None:
        clean_name = payload.name.strip()
        if not clean_name:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Имя игрока обязательно")
        updates["name"] = clean_name
    if payload.gender is not None:
        updates["gender"] = payload.gender.strip().lower()
    if payload.telegram_username is not None:
        updates["telegram_username"] = payload.telegram_username.strip().lstrip("@") or None
    if payload.telegram_id is not None:
        updates["telegram_id"] = payload.telegram_id
    if payload.chat_id is not None:
        norm_chat = to_int_or_none(payload.chat_id)
        if norm_chat is not None:
            updates["chat_id"] = norm_chat

    if not updates:
        return {"player": player_row}

    updated = await run_db(lambda: db.table("players").update(updates).eq("id", pid).execute())
    return {"player": updated.data[0] if updated.data else {**player_row, **updates}}


@router.delete("/players/{player_id}")
async def delete_chat_player(
    player_id: str,
    user: dict = Depends(get_current_user),
):
    pid = (player_id or "").strip()
    if not pid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Некорректный player_id")

    db = get_db()
    existing = await run_db(lambda: db.table("players").select("*").eq("id", pid).limit(1).execute())
    if not existing.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Игрок не найден")

    player_row = existing.data[0]
    tg_user_id = _extract_tg_user_id(user)
    await _assert_chat_admin(tg_user_id, player_row.get("chat_id"))

    await run_db(lambda: db.table("players").delete().eq("id", pid).execute())
    return {"ok": True}


@router.get("/status")
async def get_signup_status(
    game_id: str = Query(..., min_length=1),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    game = await _load_game_or_404(db, game_id)
    gid = str(game["id"])
    enriched_game = await enrich_game_metadata(db, game)

    signups_res = await run_db(
        lambda: db.table("signups")
        .select("*")
        .eq("game_id", gid)
        .neq("signup_status", "cancelled")
        .order("created_at", desc=False)
        .execute()
    )
    items = await enrich_signups(db, gid, signups_res.data or [])

    confirmed = [s for s in items if normalize_signup_status(s.get("signup_status")) == "confirmed"]
    reserve = [s for s in items if normalize_signup_status(s.get("signup_status")) == "reserve"]

    tg_user_id = _extract_tg_user_id(user)
    player_ids: set[str] = set()
    if tg_user_id is not None:
        p_res = await run_db(
            lambda: db.table("players").select("id").eq("telegram_id", tg_user_id).execute()
        )
        for p in p_res.data or []:
            if p.get("id"):
                player_ids.add(str(p["id"]))

    my_signup: dict[str, Any] | None = None
    for s in items:
        pid = str(s.get("player_id") or "").strip()
        uid = to_int_or_none(s.get("telegram_id") if s.get("telegram_id") is not None else s.get("user_id"))
        if (pid and pid in player_ids) or (tg_user_id is not None and uid == tg_user_id):
            my_signup = s
            break

    is_admin = await check_game_admin(game, tg_user_id)
    limit = game_player_limit(game)

    return {
        "game": enriched_game,
        "signups": items,
        "confirmed": confirmed,
        "reserve": reserve,
        "confirmed_count": len(confirmed),
        "reserve_count": len(reserve),
        "player_limit": limit,
        "my_signup": my_signup,
        "is_signed_up": my_signup is not None,
        "is_admin": is_admin,
    }


@router.get("/my-games")
async def get_my_games(user: dict = Depends(get_current_user)):
    db = get_db()
    tg_user_id = _extract_tg_user_id(user)
    if tg_user_id is None:
        return {"games": [], "signups": []}

    players_res = await run_db(
        lambda: db.table("players").select("*").eq("telegram_id", tg_user_id).execute()
    )
    players = players_res.data or []
    player_ids = [str(p["id"]) for p in players if p.get("id")]
    if not player_ids:
        return {"games": [], "signups": []}

    signups_res = await run_db(
        lambda: db.table("signups")
        .select("*")
        .in_("player_id", player_ids)
        .neq("signup_status", "cancelled")
        .order("created_at", desc=True)
        .execute()
    )
    user_signups = signups_res.data or []
    if not user_signups:
        return {"games": [], "signups": []}

    signup_by_game: dict[str, dict[str, Any]] = {}
    game_ids: list[str] = []
    for s in user_signups:
        gid = str(s.get("game_id") or "").strip()
        if gid and gid not in signup_by_game:
            signup_by_game[gid] = s
            game_ids.append(gid)

    if not game_ids:
        return {"games": [], "signups": []}

    games_res = await run_db(
        lambda: db.table("games").select("*").in_("id", game_ids).execute()
    )
    games_map = {str(g["id"]): g for g in (games_res.data or []) if g.get("id")}

    enriched_games: list[dict[str, Any]] = []
    for gid in game_ids:
        raw_game = games_map.get(gid)
        if not raw_game:
            continue
        enriched_game = await enrich_game_metadata(db, raw_game)
        su = signup_by_game[gid]
        norm_status = normalize_signup_status(su.get("signup_status"))
        pay_status = str(su.get("payment_status") or "unpaid").strip().lower()
        enriched_game["signup_id"] = su.get("id")
        enriched_game["signup_status"] = norm_status
        enriched_game["status_label"] = to_legacy_signup_status(norm_status)
        enriched_game["payment_status"] = pay_status
        enriched_game["is_paid"] = pay_status == "approved"
        enriched_games.append(enriched_game)

    enriched_games.sort(
        key=lambda g: (
            str(g.get("date") or ""),
            str(g.get("start_time") or ""),
        ),
        reverse=True,
    )

    return {"games": enriched_games, "signups": user_signups}


@router.get("/game/{game_id}")
async def get_game_signups(game_id: str, user: dict = Depends(get_current_user)):
    _ = user
    db = get_db()
    game = await _load_game_or_404(db, game_id)
    gid = str(game["id"])

    signups_res = await run_db(
        lambda: db.table("signups")
        .select("*")
        .eq("game_id", gid)
        .neq("signup_status", "cancelled")
        .order("created_at", desc=False)
        .execute()
    )
    items = await enrich_signups(db, gid, signups_res.data or [])
    enriched_game = await enrich_game_metadata(db, game)
    return {"game": enriched_game, "signups": items}


@router.post("/join")
async def join_game(payload: SignupSchema, user: dict = Depends(get_current_user)):
    db = get_db()
    game = await _load_game_or_404(db, payload.game_id)
    ensure_game_open_for_signup(game)

    gid = str(game["id"])
    tg_user_id = _extract_tg_user_id(user)
    display_name = _format_user_display_name(user, tg_user_id)
    username = str(user.get("username") or "").strip().lstrip("@") or None

    player = await _get_or_create_player_for_game(
        db,
        game=game,
        tg_user_id=tg_user_id,
        display_name=display_name,
        username=username,
    )
    player_id = str(player["id"])

    existing_res = await run_db(
        lambda: db.table("signups")
        .select("*")
        .eq("game_id", gid)
        .eq("player_id", player_id)
        .limit(1)
        .execute()
    )

    current_confirmed_res = await run_db(
        lambda: db.table("signups")
        .select("id", count="exact")
        .eq("game_id", gid)
        .eq("signup_status", "confirmed")
        .execute()
    )
    confirmed_count = int(current_confirmed_res.count or 0)
    limit = game_player_limit(game)
    desired_status = "confirmed" if (limit <= 0 or confirmed_count < limit) else "reserve"

    if existing_res.data:
        signup_row = existing_res.data[0]
        signup_id = str(signup_row["id"])
        current_status = normalize_signup_status(signup_row.get("signup_status"))
        target_status = current_status if current_status in ("confirmed", "reserve") else desired_status
        updated_res = await run_db(
            lambda: db.table("signups")
            .update({"signup_status": target_status})
            .eq("id", signup_id)
            .execute()
        )
        signup_row = updated_res.data[0] if updated_res.data else {**signup_row, "signup_status": target_status}
    else:
        inserted_res = await run_db(
            lambda: db.table("signups")
            .insert(
                {
                    "game_id": gid,
                    "player_id": player_id,
                    "signup_status": desired_status,
                    "payment_status": "unpaid",
                }
            )
            .execute()
        )
        if not inserted_res.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Не удалось сохранить запись на игру",
            )
        signup_row = inserted_res.data[0]
        signup_id = str(signup_row["id"])

    final_status = normalize_signup_status(signup_row.get("signup_status"))
    current_pay = str(signup_row.get("payment_status") or "unpaid").strip().lower()
    resolved_pay = await try_charge_deposit_for_signup(
        db=db,
        game=game,
        game_id=gid,
        signup_id=signup_id,
        player_id=player_id,
        signup_status=final_status,
        current_payment_status=current_pay,
        strict_insufficient=False,
    )
    signup_row["payment_status"] = resolved_pay

    schedule_background(sync_announcement_message(gid))
    return {"signup": signup_row, "signup_status": final_status, "payment_status": resolved_pay}


@router.post("/leave")
async def leave_game(payload: SignupSchema, user: dict = Depends(get_current_user)):
    db = get_db()
    game = await _load_game_or_404(db, payload.game_id)
    ensure_game_open_for_signup(game)

    gid = str(game["id"])
    tg_user_id = _extract_tg_user_id(user)
    chat_id = to_int_or_none(game_chat_id(game))
    player = await find_player_by_telegram(db, tg_user_id, chat_id) if tg_user_id is not None else None
    if not player:
        return {"ok": True, "refunded": False}

    player_id = str(player["id"])
    existing_res = await run_db(
        lambda: db.table("signups")
        .select("*")
        .eq("game_id", gid)
        .eq("player_id", player_id)
        .limit(1)
        .execute()
    )
    if not existing_res.data:
        return {"ok": True, "refunded": False}

    signup_row = existing_res.data[0]
    new_balance = await refund_signup_deposit_if_charged(
        db=db,
        game=game,
        game_id=gid,
        signup=signup_row,
        player_id=player_id,
    )

    await run_db(lambda: db.table("signups").delete().eq("id", signup_row["id"]).execute())
    await _rebalance_confirmed_and_reserve(db, game, gid)
    schedule_background(sync_announcement_message(gid))

    return {
        "ok": True,
        "refunded": new_balance is not None,
        "new_balance": new_balance,
    }


@router.post("/admin/add")
async def admin_add_signup(
    payload: AdminAddSignupSchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    game = await _load_game_or_404(db, payload.game_id)
    ensure_game_open_for_signup(game, allow_closed_edit=True)

    tg_user_id = _extract_tg_user_id(user)
    if not await check_game_admin(game, tg_user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    gid = str(game["id"])
    player: dict[str, Any] | None = None

    if payload.player_id:
        p_res = await run_db(
            lambda: db.table("players").select("*").eq("id", payload.player_id).limit(1).execute()
        )
        if p_res.data:
            player = p_res.data[0]

    if player is None and payload.telegram_id is not None:
        player = await find_player_by_telegram(db, payload.telegram_id, to_int_or_none(game_chat_id(game)))

    if player is None:
        fallback_name = payload.name or (
            f"@{payload.telegram_username}"
            if payload.telegram_username
            else (f"Игрок #{payload.telegram_id}" if payload.telegram_id else "Участник")
        )
        player = await _get_or_create_player_for_game(
            db,
            game=game,
            tg_user_id=payload.telegram_id,
            display_name=fallback_name,
            username=payload.telegram_username,
            gender=payload.gender or "unknown",
        )

    player_id = str(player["id"])
    desired_pay = payload.effective_payment_status()

    existing_res = await run_db(
        lambda: db.table("signups")
        .select("*")
        .eq("game_id", gid)
        .eq("player_id", player_id)
        .limit(1)
        .execute()
    )

    if existing_res.data:
        signup_row = existing_res.data[0]
        signup_id = str(signup_row["id"])
        updated_res = await run_db(
            lambda: db.table("signups")
            .update({"signup_status": "confirmed", "payment_status": desired_pay})
            .eq("id", signup_id)
            .execute()
        )
        signup_row = updated_res.data[0] if updated_res.data else {**signup_row, "payment_status": desired_pay}
    else:
        inserted_res = await run_db(
            lambda: db.table("signups")
            .insert(
                {
                    "game_id": gid,
                    "player_id": player_id,
                    "signup_status": "confirmed",
                    "payment_status": desired_pay,
                }
            )
            .execute()
        )
        if not inserted_res.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Не удалось добавить запись игрока",
            )
        signup_row = inserted_res.data[0]
        signup_id = str(signup_row["id"])

    if desired_pay == "approved":
        resolved_pay = await try_charge_deposit_for_signup(
            db=db,
            game=game,
            game_id=gid,
            signup_id=signup_id,
            player_id=player_id,
            signup_status="confirmed",
            current_payment_status="unpaid",
            strict_insufficient=False,
        )
        signup_row["payment_status"] = resolved_pay

    schedule_background(sync_announcement_message(gid))
    return {"signup": signup_row}


@router.patch("/{signup_id}/pay")
async def toggle_signup_payment(
    signup_id: str,
    payload: TogglePaySchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    sid = (signup_id or "").strip()
    s_res = await run_db(lambda: db.table("signups").select("*").eq("id", sid).limit(1).execute())
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Запись не найдена")

    signup_row = s_res.data[0]
    game = await _load_game_or_404(db, str(signup_row["game_id"]))
    ensure_game_open_for_signup(game, allow_closed_edit=True)

    tg_user_id = _extract_tg_user_id(user)
    if not await check_game_admin(game, tg_user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    current_status = str(signup_row.get("payment_status") or "unpaid").strip().lower()
    target_status = payload.effective_payment_status()
    if target_status is None:
        target_status = "unpaid" if current_status == "approved" else "approved"

    gid = str(game["id"])
    player_id = str(signup_row["player_id"])

    if target_status == "approved" and current_status != "approved":
        await run_db(
            lambda: db.table("signups")
            .update({"payment_status": "approved"})
            .eq("id", sid)
            .execute()
        )
        resolved = await try_charge_deposit_for_signup(
            db=db,
            game=game,
            game_id=gid,
            signup_id=sid,
            player_id=player_id,
            signup_status=normalize_signup_status(signup_row.get("signup_status")),
            current_payment_status="unpaid",
            strict_insufficient=False,
        )
        signup_row["payment_status"] = resolved
    else:
        await run_db(
            lambda: db.table("signups")
            .update({"payment_status": target_status})
            .eq("id", sid)
            .execute()
        )
        signup_row["payment_status"] = target_status

    schedule_background(sync_announcement_message(gid))
    return {"signup": signup_row, "payment_status": signup_row["payment_status"]}


@router.delete("/{signup_id}")
async def admin_remove_signup(
    signup_id: str,
    payload: AdminRemoveSignupSchema | None = None,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    sid = (signup_id or "").strip()
    s_res = await run_db(lambda: db.table("signups").select("*").eq("id", sid).limit(1).execute())
    if not s_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Запись не найдена")

    signup_row = s_res.data[0]
    game = await _load_game_or_404(db, str(signup_row["game_id"]))
    ensure_game_open_for_signup(game, allow_closed_edit=True)

    tg_user_id = _extract_tg_user_id(user)
    if not await check_game_admin(game, tg_user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    gid = str(game["id"])
    player_id = str(signup_row["player_id"])
    should_refund = bool(payload.should_refund_to_deposit()) if payload else False

    new_balance: float | None = None
    if should_refund:
        new_balance = await refund_signup_deposit_if_charged(
            db=db,
            game=game,
            game_id=gid,
            signup=signup_row,
            player_id=player_id,
        )

    await run_db(lambda: db.table("signups").delete().eq("id", sid).execute())
    await _rebalance_confirmed_and_reserve(db, game, gid)
    schedule_background(sync_announcement_message(gid))

    return {
        "ok": True,
        "refunded": new_balance is not None,
        "new_balance": new_balance,
    }