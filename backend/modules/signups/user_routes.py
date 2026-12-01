from __future__ import annotations

import asyncio
import logging
import re
from types import SimpleNamespace
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.modules.payments.repository import get_player_deposit_balance
from backend.modules.signups.game_context import (
    VALID_PAYMENT_STATUSES,
    enrich_game_metadata,
    ensure_game_open_for_signup,
    extract_entry_fee,
    parse_non_negative_float,
    refund_signup_deposit_if_charged,
    resolve_venue_name,
    to_int_or_none,
    try_charge_deposit_for_signup,
)
from backend.modules.signups.helpers import (
    cache_tg_name,
    check_game_admin,
    enrich_signups,
    find_player_by_telegram,
    format_tg_user_name,
    game_chat_id,
    game_player_limit,
    normalize_signup_status,
    resolve_player_identity_key,
    run_db,
    schedule_background,
    sync_announcement_message,
    to_legacy_signup_status,
)
from backend.modules.signups.schemas import SignupSchema

router = APIRouter()
logger = logging.getLogger(__name__)

_UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)

_to_int_or_none = to_int_or_none
_ensure_game_open_for_signup = ensure_game_open_for_signup
_parse_non_negative_float = parse_non_negative_float
_extract_entry_fee = extract_entry_fee
_resolve_venue_name = resolve_venue_name
_try_charge_deposit_for_signup = try_charge_deposit_for_signup


def _is_uuid(val: Any) -> bool:
    return isinstance(val, str) and bool(_UUID_RE.match(val.strip()))


async def _collect_user_player_keys(db: Any, user_id: int) -> list[str]:
    p_res = await run_db(
        lambda: db.table("players").select("*").eq("telegram_id", user_id).execute()
    )
    player_keys: list[str] = []
    for p in (p_res.data or []):
        for candidate in (
            resolve_player_identity_key(p),
            str(p.get("id") or "").strip(),
            str(p.get("player_id") or "").strip(),
        ):
            if candidate and _is_uuid(candidate) and candidate not in player_keys:
                player_keys.append(candidate)
    return player_keys


@router.post("/{signup_id}/pay-from-deposit")
async def pay_signup_from_deposit(signup_id: str, user: dict = Depends(get_current_user)):
    user_id = to_int_or_none(user.get("id"))
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")

    db = get_db()
    try:
        s_res = await run_db(
            lambda: db.table("signups")
            .select("*")
            .eq("id", signup_id)
            .limit(1)
            .execute()
        )
        if not s_res.data:
            raise HTTPException(status_code=404, detail="Signup not found")
        signup = s_res.data[0]
        game_id = str(signup["game_id"])

        game_res = await run_db(lambda: db.table("games").select("*").eq("id", game_id).limit(1).execute())
        if not game_res.data:
            raise HTTPException(status_code=404, detail="Game not found")
        game = game_res.data[0]
        ensure_game_open_for_signup(game)

        chat_id = game_chat_id(game)
        player_id = str(
            resolve_player_identity_key(signup) or signup.get("player_id") or ""
        ).strip()
        player_rec = await find_player_by_telegram(db, user_id, chat_id) if chat_id is not None else None
        user_keys = set(await _collect_user_player_keys(db, user_id))
        player_rec_key = resolve_player_identity_key(player_rec) if player_rec else None
        is_admin = await check_game_admin(game, user_id)
        is_owner_of_signup = bool(
            (player_rec_key and player_rec_key == player_id)
            or (player_id and player_id in user_keys)
            or (to_int_or_none(signup.get("telegram_id")) == user_id)
        )
        if not is_admin and not is_owner_of_signup:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

        payment_status = await try_charge_deposit_for_signup(
            db=db,
            game=game,
            game_id=game_id,
            signup_id=str(signup["id"]),
            player_id=player_id,
            signup_status=str(signup.get("signup_status") or "confirmed"),
            current_payment_status=str(signup.get("payment_status") or "unpaid"),
            strict_insufficient=True,
        )
        deposit_balance = (
            await run_db(lambda: get_player_deposit_balance(chat_id, player_id))
            if chat_id is not None and player_id
            else 0.0
        )
        schedule_background(sync_announcement_message(game_id))
        return {
            "success": True,
            "payment_status": payment_status,
            "is_paid": payment_status == "approved",
            "deposit_balance": deposit_balance,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error paying signup %s from deposit: %s", signup_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/my-games")
async def get_my_games(user: dict = Depends(get_current_user)):
    """Returns all games where the current user is signed up, along with their signup status."""
    user_id = to_int_or_none(user.get("id"))
    if user_id is None:
        return {"games": []}

    db = get_db()
    try:
        player_keys = await _collect_user_player_keys(db, user_id)
        if not player_keys:
            return {"games": []}

        signups_res = await run_db(
            lambda: db.table("signups")
            .select("game_id, signup_status, payment_status, receipt_link, player_id")
            .in_("player_id", player_keys)
            .execute()
        )

        merged_signups: list[dict[str, Any]] = []
        seen_signup_keys: set[str] = set()
        for row in (signups_res.data or []):
            dedup_key = (
                f"{row.get('game_id')}:"
                f"{resolve_player_identity_key(row) or row.get('player_id')}"
            )
            if dedup_key not in seen_signup_keys:
                seen_signup_keys.add(dedup_key)
                merged_signups.append(row)

        if not merged_signups:
            return {"games": []}

        game_ids = list({s["game_id"] for s in merged_signups if s.get("game_id")})
        signup_map: dict[str, dict[str, Any]] = {}
        for s in merged_signups:
            gid = s.get("game_id")
            if gid:
                st = normalize_signup_status(s.get("signup_status"))
                p_st = (s.get("payment_status") or "unpaid").strip().lower()
                signup_map[gid] = {
                    "signup_status": st,
                    "status": to_legacy_signup_status(st),
                    "payment_status": p_st,
                    "is_paid": p_st == "approved",
                    "receipt_link": s.get("receipt_link"),
                }

        games_res = await run_db(
            lambda: db.table("games")
            .select("*")
            .in_("id", game_ids)
            .order("date", desc=True)
            .execute()
        )
        games = games_res.data or []

        result = []
        for g in games:
            gid = g.get("id")
            enriched_g = await enrich_game_metadata(db, g)
            s_info = signup_map.get(gid, {})
            result.append({
                "game": enriched_g,
                "signup_status": s_info.get("signup_status"),
                "status": s_info.get("status"),
                "payment_status": s_info.get("payment_status", "unpaid"),
                "is_paid": bool(s_info.get("is_paid", False)),
                "receipt_link": s_info.get("receipt_link"),
            })

        return {"games": result}
    except Exception as e:
        logger.error("Error fetching my games for user %s: %s", user_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/status")
async def get_signup_status(game_id: str, user: dict = Depends(get_current_user)):
    user_id = to_int_or_none(user.get("id"))
    db = get_db()

    try:
        game_res, signups_res = await asyncio.gather(
            run_db(lambda: db.table("games").select("*").eq("id", game_id).execute()),
            run_db(
                lambda: db.table("signups")
                .select("*")
                .eq("game_id", game_id)
                .order("created_at", desc=False)
                .execute()
            ),
        )

        if not game_res.data:
            raise HTTPException(status_code=404, detail="Game not found")
        game = dict(game_res.data[0])
        player_limit = game_player_limit(game)
        chat_id = game_chat_id(game)

        signups, is_admin, enriched_game = await asyncio.gather(
            enrich_signups(db, game_id, signups_res.data or []),
            check_game_admin(game, user_id),
            enrich_game_metadata(db, game),
        )
        game = enriched_game
        venue_name = str(game.get("venue_name") or "Уточняется")

        active_signups = [s for s in signups if s.get("signup_status") != "cancelled"]
        main_list = [s for s in active_signups if s.get("signup_status") == "confirmed"]
        reserve_list = [s for s in active_signups if s.get("signup_status") == "reserve"]

        user_keys = set(await _collect_user_player_keys(db, user_id)) if user_id is not None else set()
        user_signup = next(
            (
                s for s in active_signups
                if user_id is not None
                and (
                    (s.get("telegram_id") is not None and str(s.get("telegram_id")) == str(user_id))
                    or (s.get("user_id") is not None and str(s.get("user_id")) == str(user_id))
                    or (resolve_player_identity_key(s) in user_keys)
                    or (str(s.get("player_id") or "").strip() in user_keys)
                )
            ),
            None,
        )

        player_id: str | None = None
        if user_signup:
            player_id = resolve_player_identity_key(user_signup) or (
                str(user_signup["player_id"]) if user_signup.get("player_id") else None
            )
        if not player_id and user_id is not None and chat_id is not None:
            player_rec = await find_player_by_telegram(db, user_id, chat_id)
            if player_rec:
                player_id = resolve_player_identity_key(player_rec)

        deposit_balance = 0.0
        if player_id and chat_id is not None:
            deposit_balance = await run_db(
                lambda: get_player_deposit_balance(chat_id, player_id)
            )

        status_val = "not_registered"
        signup_status_val = None
        message = f"Свободных мест: {max(0, player_limit - len(main_list))}"
        user_is_paid = False
        user_payment_status = "unpaid"

        if user_signup:
            user_is_paid = bool(user_signup.get("is_paid", False))
            user_payment_status = user_signup.get("payment_status", "unpaid")
            signup_status_val = user_signup.get("signup_status")
            if signup_status_val == "confirmed":
                status_val = "main"
                message = "Вы записаны в ОСНОВНОЙ состав!"
            else:
                status_val = "reserve"
                message = "Мест нет, вы находитесь в РЕЗЕРВЕ."

        return {
            "status": status_val,
            "signup_status": signup_status_val,
            "is_paid": user_is_paid,
            "payment_status": user_payment_status,
            "signup_id": user_signup.get("id") if user_signup else None,
            "message": message,
            "main_count": len(main_list),
            "reserve_count": len(reserve_list),
            "max_players": player_limit,
            "player_limit": player_limit,
            "venue_name": venue_name,
            "chat_title": game.get("chat_title"),
            "scoreboard": game.get("scoreboard"),
            "current_score": game.get("current_score"),
            "deposit_balance": deposit_balance,
            "game": game,
            "signups": active_signups,
            "is_admin": is_admin,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error getting signup status for game %s, user %s: %s", game_id, user_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/")
async def cancel_signup(game_id: str, user: dict = Depends(get_current_user)):
    user_id = to_int_or_none(user.get("id"))
    db = get_db()

    try:
        game_res = await run_db(
            lambda: db.table("games").select("player_limit, chat_id, status, entry_fee, price").eq("id", game_id).execute()
        )
        if not game_res.data:
            raise HTTPException(status_code=404, detail="Game not found")
        game = game_res.data[0]
        ensure_game_open_for_signup(game)

        chat_id = game_chat_id(game)
        player_limit = game_player_limit(game)

        refunded_balance: float | None = None
        player_rec = await find_player_by_telegram(db, user_id, chat_id) if user_id is not None else None
        user_keys = set(await _collect_user_player_keys(db, user_id)) if user_id is not None else set()
        player_key = resolve_player_identity_key(player_rec) if player_rec else (str(user_id) if user_id is not None else None)
        if user_keys or player_key:
            existing_res = await run_db(
                lambda: db.table("signups")
                .select("id, player_id, signup_status, payment_status")
                .eq("game_id", game_id)
                .execute()
            )
            matching_signups = [
                row for row in (existing_res.data or [])
                if (resolve_player_identity_key(row) in user_keys)
                or (str(row.get("player_id") or "").strip() in user_keys)
                or (player_key and resolve_player_identity_key(row) == player_key)
            ]
            target_signup = matching_signups[0] if matching_signups else None
            refund_pid = (
                resolve_player_identity_key(target_signup)
                or str(target_signup.get("player_id") or "").strip()
                or player_key
            ) if target_signup else player_key
            refunded_balance = await refund_signup_deposit_if_charged(
                db=db,
                game=game,
                game_id=game_id,
                signup=target_signup,
                player_id=refund_pid,
                notes=f"Возврат депозита при отмене записи в игре {game_id}",
            )
            for row in matching_signups:
                row_id = row.get("id")
                if row_id is not None:
                    await run_db(
                        lambda rid=row_id: db.table("signups").delete().eq("id", rid).execute()
                    )

        signups_res = await run_db(
            lambda: db.table("signups")
            .select("*")
            .eq("game_id", game_id)
            .order("created_at", desc=False)
            .execute()
        )
        all_signups = [
            s for s in (signups_res.data or [])
            if normalize_signup_status(s.get("signup_status")) != "cancelled"
        ]
        main_list = [s for s in all_signups if normalize_signup_status(s.get("signup_status")) == "confirmed"]
        reserve_list = [s for s in all_signups if normalize_signup_status(s.get("signup_status")) == "reserve"]

        if len(main_list) < player_limit and reserve_list:
            promoted = reserve_list[0]
            promoted_pid = resolve_player_identity_key(promoted) or str(promoted.get("player_id") or "")
            await run_db(
                lambda: db.table("signups")
                .update({"signup_status": "confirmed"})
                .eq("id", promoted["id"])
                .execute()
            )
            await try_charge_deposit_for_signup(
                db=db,
                game=game,
                game_id=game_id,
                signup_id=str(promoted["id"]),
                player_id=promoted_pid,
                signup_status="confirmed",
                current_payment_status=str(promoted.get("payment_status") or "unpaid"),
            )

        schedule_background(sync_announcement_message(game_id))
        resp: dict[str, Any] = {"success": True}
        if refunded_balance is not None:
            resp["deposit_balance"] = refunded_balance
        return resp
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error cancelling signup for user %s in game %s: %s", user_id, game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/")
async def signup_user(payload: SignupSchema, user: dict = Depends(get_current_user)):
    user_id = to_int_or_none(user.get("id"))
    game_id = payload.game_id
    db = get_db()

    try:
        game_res, signups_res = await asyncio.gather(
            run_db(lambda: db.table("games").select("player_limit, chat_id, status, entry_fee, price").eq("id", game_id).execute()),
            run_db(
                lambda: db.table("signups")
                .select("id, player_id, signup_status, payment_status")
                .eq("game_id", game_id)
                .execute()
            ),
        )

        if not game_res.data:
            raise HTTPException(status_code=404, detail="Game not found")

        game = game_res.data[0]
        ensure_game_open_for_signup(game)

        player_limit = game_player_limit(game)
        chat_id = game_chat_id(game)

        tg_obj = SimpleNamespace(**user)
        tg_name = format_tg_user_name(tg_obj) or "Участник"
        tg_username = (user.get("username") or "").strip().lstrip("@") or None

        player_id: str | None = None
        if user_id is not None:
            cache_tg_name(user_id, tg_name)
            player_rec = await find_player_by_telegram(db, user_id, chat_id)
            if player_rec:
                player_id = resolve_player_identity_key(player_rec)
                if tg_username and not player_rec.get("telegram_username") and player_rec.get("id") is not None:
                    rec_id = player_rec["id"]
                    await run_db(
                        lambda: db.table("players")
                        .update({"telegram_username": tg_username})
                        .eq("id", rec_id)
                        .execute()
                    )
            else:
                created_p = await run_db(
                    lambda: db.table("players")
                    .insert(
                        {
                            "chat_id": chat_id,
                            "name": tg_name,
                            "gender": "unknown",
                            "telegram_id": user_id,
                            "telegram_username": tg_username,
                        }
                    )
                    .execute()
                )
                if created_p.data:
                    player_id = resolve_player_identity_key(created_p.data[0]) or str(user_id)
                else:
                    player_id = str(user_id)

        if not player_id or not _is_uuid(player_id):
            raise HTTPException(status_code=400, detail="Не удалось определить UUID профиля игрока")

        user_keys = set(await _collect_user_player_keys(db, user_id)) if user_id is not None else {str(player_id)}
        user_keys.add(str(player_id))

        existing_rows = [
            s for s in (signups_res.data or [])
            if (resolve_player_identity_key(s) in user_keys)
            or (str(s.get("player_id") or "").strip() in user_keys)
        ]
        if existing_rows:
            existing_status = normalize_signup_status(existing_rows[0].get("signup_status"))
            if existing_status != "cancelled":
                existing_payment = (existing_rows[0].get("payment_status") or "unpaid").strip().lower()
                existing_payment = await try_charge_deposit_for_signup(
                    db=db,
                    game=game,
                    game_id=game_id,
                    signup_id=str(existing_rows[0]["id"]),
                    player_id=str(player_id),
                    signup_status=existing_status,
                    current_payment_status=existing_payment,
                )
                return {
                    "success": True,
                    "signup_status": existing_status,
                    "status": to_legacy_signup_status(existing_status),
                    "payment_status": existing_payment,
                    "is_paid": existing_payment == "approved",
                }

        active_signups = [
            s for s in (signups_res.data or [])
            if normalize_signup_status(s.get("signup_status")) != "cancelled"
        ]
        main_count = sum(1 for s in active_signups if normalize_signup_status(s.get("signup_status")) == "confirmed")
        signup_status = "confirmed" if main_count < player_limit else "reserve"

        signup_id = None
        if existing_rows:
            signup_id = str(existing_rows[0]["id"])
            await run_db(
                lambda: db.table("signups")
                .update({"signup_status": signup_status, "payment_status": "unpaid"})
                .eq("id", signup_id)
                .execute()
            )
        else:
            ins_signup = await run_db(
                lambda: db.table("signups")
                .insert(
                    {
                        "game_id": game_id,
                        "player_id": player_id,
                        "signup_status": signup_status,
                        "payment_status": "unpaid",
                    }
                )
                .execute()
            )
            if ins_signup.data:
                signup_id = str(ins_signup.data[0]["id"])

        final_payment_status = "unpaid"
        if signup_id:
            final_payment_status = await try_charge_deposit_for_signup(
                db=db,
                game=game,
                game_id=game_id,
                signup_id=signup_id,
                player_id=str(player_id),
                signup_status=signup_status,
                current_payment_status="unpaid",
            )

        schedule_background(sync_announcement_message(game_id))
        return {
            "success": True,
            "signup_status": signup_status,
            "status": to_legacy_signup_status(signup_status),
            "payment_status": final_payment_status,
            "is_paid": final_payment_status == "approved",
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error signing up user %s for game %s: %s", user_id, game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")