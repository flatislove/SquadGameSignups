from __future__ import annotations

import asyncio
import logging
import math
import re
from types import SimpleNamespace
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.modules.payments.repository import (
    InsufficientDepositError,
    get_player_deposit_balance,
    process_player_deposit_charge,
    refund_deposit_transaction,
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
    run_db,
    schedule_background,
    sync_announcement_message,
    to_legacy_signup_status,
)
from backend.modules.signups.schemas import SignupSchema

router = APIRouter()
logger = logging.getLogger(__name__)

VALID_PAYMENT_STATUSES = ("unpaid", "pending", "approved", "rejected")


def _to_int_or_none(raw: object) -> int | None:
    if raw is None or isinstance(raw, bool):
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


def _ensure_game_open_for_signup(game: dict, allow_closed_edit: bool = False) -> None:
    game_status = str(game.get("status") or "").strip().lower()
    if game_status == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Отменённая игра недоступна для записи",
        )
    if game_status == "closed" and not allow_closed_edit:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Игровой день закрыт; запись и изменения заблокированы",
        )


def _parse_non_negative_float(raw: Any) -> float | None:
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return max(0.0, val) if math.isfinite(val) else None
    text = str(raw).replace(",", ".").strip()
    if not text:
        return None
    match = re.search(r"-?\d+(?:\.\d+)?", text)
    if not match:
        return None
    try:
        val = float(match.group(0))
        return max(0.0, val) if math.isfinite(val) else None
    except ValueError:
        return None


def _extract_entry_fee(game: dict) -> float:
    ef = _parse_non_negative_float(game.get("entry_fee"))
    if ef is not None and ef > 0.0:
        return ef
    price = _parse_non_negative_float(game.get("price"))
    return price if price is not None else 0.0


async def _resolve_venue_name(db, game: dict) -> str:
    existing = str(game.get("venue_name") or game.get("loc_name") or "").strip()
    venue_id = str(game.get("venue_id") or "").strip()
    if venue_id:
        try:
            v_res = await run_db(
                lambda: db.table("venues").select("name").eq("id", venue_id).limit(1).execute()
            )
            if v_res.data:
                v_name = str(v_res.data[0].get("name") or "").strip()
                if v_name:
                    return v_name
        except Exception as exc:
            logger.warning("Failed to resolve venue %s: %s", venue_id, exc)
    return existing or "Уточняется"


async def _refund_signup_deposit_if_charged(
    *,
    db,
    game: dict,
    game_id: str,
    signup: dict[str, Any] | None,
    player_id: str | None,
    notes: str | None = None,
) -> float | None:
    """Refunds deposit charge for a signup if a charge exists and hasn't been refunded yet."""
    if not player_id:
        return None

    chat_id = _to_int_or_none(game_chat_id(game))
    if chat_id is None:
        return None

    pid = str(player_id).strip()
    gid = str(game_id).strip()
    sid = str(signup.get("id")).strip() if signup and signup.get("id") is not None else None

    try:
        tx_res = await run_db(
            lambda: db.table("deposit_transactions")
            .select("id, amount, type, game_id, signup_id")
            .eq("chat_id", chat_id)
            .eq("player_id", pid)
            .execute()
        )
        rows = tx_res.data or []
    except Exception as exc:
        logger.warning(
            "Failed to query deposit_transactions for refund chat=%s player=%s game=%s: %s",
            chat_id,
            pid,
            gid,
            exc,
        )
        return None

    charged_total = 0.0
    refunded_total = 0.0
    for tx in rows:
        tx_gid = str(tx.get("game_id") or "").strip()
        tx_sid = str(tx.get("signup_id") or "").strip()
        matches_signup = bool(sid and tx_sid == sid)
        matches_game = bool(gid and tx_gid == gid and (not sid or not tx_sid or tx_sid == sid))
        if not (matches_signup or matches_game):
            continue

        tx_type = str(tx.get("type") or "").strip().lower()
        raw_amt = _parse_non_negative_float(abs(float(tx.get("amount") or 0.0))) or 0.0
        try:
            signed_amt = float(tx.get("amount") or 0.0)
        except (TypeError, ValueError):
            signed_amt = 0.0

        if tx_type in ("game_charge", "writeoff", "debit") or signed_amt < 0:
            charged_total = round(charged_total + (abs(signed_amt) if signed_amt < 0 else raw_amt), 2)
        elif tx_type == "refund" or signed_amt > 0:
            refunded_total = round(refunded_total + (signed_amt if signed_amt > 0 else raw_amt), 2)

    refund_amount = round(charged_total - refunded_total, 2)
    if refund_amount <= 0.0:
        payment_status = str((signup or {}).get("payment_status") or "").strip().lower()
        entry_fee = _extract_entry_fee(game)
        if payment_status == "approved" and entry_fee > 0.0 and refunded_total <= 0.0:
            refund_amount = entry_fee
        else:
            return None

    new_balance = await run_db(
        lambda: refund_deposit_transaction(
            chat_id=chat_id,
            player_id=pid,
            amount=refund_amount,
            game_id=gid,
            signup_id=sid,
            notes=notes or f"Возврат за отмену записи в игре {gid}",
        )
    )
    return new_balance


async def _try_charge_deposit_for_signup(
    *,
    db,
    game: dict,
    game_id: str,
    signup_id: str,
    player_id: str,
    signup_status: str,
    current_payment_status: str = "unpaid",
    strict_insufficient: bool = False,
) -> str:
    """Attempts to charge game entry_fee from player group deposit when confirmed & unpaid."""
    normalized_payment = (current_payment_status or "unpaid").strip().lower()
    if normalize_signup_status(signup_status) != "confirmed":
        return normalized_payment
    if normalized_payment == "approved":
        return "approved"

    entry_fee = _extract_entry_fee(game)
    if entry_fee <= 0 or not signup_id or not player_id:
        return normalized_payment

    chat_id = game_chat_id(game)
    if chat_id is None:
        return normalized_payment

    try:
        charge_res = await run_db(
            lambda: process_player_deposit_charge(
                chat_id=chat_id,
                player_id=str(player_id),
                game_id=str(game_id),
                signup_id=str(signup_id),
                entry_fee=entry_fee,
            )
        )
    except InsufficientDepositError as exc:
        await run_db(
            lambda: db.table("signups")
            .update({"payment_status": "unpaid"})
            .eq("id", str(signup_id))
            .execute()
        )
        if strict_insufficient:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc
        return "unpaid"

    charged = False
    reported_status: str | None = None
    if isinstance(charge_res, tuple) and len(charge_res) >= 2:
        charged = bool(charge_res[0])
        reported_status = str(charge_res[1] or "").strip().lower() or None
    elif isinstance(charge_res, dict):
        charged = bool(
            charge_res.get("charged")
            or charge_res.get("is_paid")
            or str(charge_res.get("payment_status") or "").strip().lower() == "approved"
        )
        reported_status = str(charge_res.get("payment_status") or "").strip().lower() or None

    if charged:
        await run_db(
            lambda: db.table("signups")
            .update({"payment_status": "approved"})
            .eq("id", str(signup_id))
            .execute()
        )
        return "approved"

    refreshed = await run_db(
        lambda: db.table("signups").select("payment_status").eq("id", str(signup_id)).execute()
    )
    if refreshed.data and refreshed.data[0].get("payment_status"):
        resolved = str(refreshed.data[0]["payment_status"]).strip().lower()
        if resolved == "unpaid" and strict_insufficient:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Недостаточно средств на депозите",
            )
        return resolved
    if reported_status in VALID_PAYMENT_STATUSES:
        if reported_status == "unpaid" and strict_insufficient:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Недостаточно средств на депозите",
            )
        return reported_status
    return normalized_payment


@router.post("/{signup_id}/pay-from-deposit")
async def pay_signup_from_deposit(signup_id: str, user: dict = Depends(get_current_user)):
    user_id = _to_int_or_none(user.get("id"))
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")

    db = get_db()
    try:
        s_res = await run_db(
            lambda: db.table("signups")
            .select("id, game_id, player_id, signup_status, payment_status")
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
        _ensure_game_open_for_signup(game)

        chat_id = game_chat_id(game)
        player_id = str(signup.get("player_id") or "")
        player_rec = await find_player_by_telegram(db, user_id, chat_id) if chat_id is not None else None
        is_admin = await check_game_admin(game, user_id)
        is_owner_of_signup = bool(player_rec and str(player_rec.get("id")) == player_id)
        if not is_admin and not is_owner_of_signup:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

        payment_status = await _try_charge_deposit_for_signup(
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
    user_id = _to_int_or_none(user.get("id"))
    if user_id is None:
        return {"games": []}

    db = get_db()
    try:
        p_res = await run_db(
            lambda: db.table("players").select("id").eq("telegram_id", user_id).execute()
        )
        player_ids = [str(p["id"]) for p in (p_res.data or []) if p.get("id")]
        if not player_ids:
            return {"games": []}

        signups_res = await run_db(
            lambda: db.table("signups")
            .select("game_id, signup_status, payment_status, receipt_link")
            .in_("player_id", player_ids)
            .execute()
        )
        signups = signups_res.data or []
        if not signups:
            return {"games": []}

        game_ids = list({s["game_id"] for s in signups if s.get("game_id")})
        signup_map: dict[str, dict[str, Any]] = {}
        for s in signups:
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
            s_info = signup_map.get(gid, {})
            result.append({
                "game": g,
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
    user_id = _to_int_or_none(user.get("id"))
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

        signups, is_admin, venue_name = await asyncio.gather(
            enrich_signups(db, game_id, signups_res.data or []),
            check_game_admin(game, user_id),
            _resolve_venue_name(db, game),
        )
        game["venue_name"] = venue_name

        active_signups = [s for s in signups if s.get("signup_status") != "cancelled"]
        main_list = [s for s in active_signups if s.get("signup_status") == "confirmed"]
        reserve_list = [s for s in active_signups if s.get("signup_status") == "reserve"]

        user_signup = next(
            (
                s for s in active_signups
                if user_id is not None
                and s.get("telegram_id") is not None
                and str(s.get("telegram_id")) == str(user_id)
            ),
            None,
        )

        player_id: str | None = None
        if user_signup and user_signup.get("player_id"):
            player_id = str(user_signup["player_id"])
        elif user_id is not None and chat_id is not None:
            player_rec = await find_player_by_telegram(db, user_id, chat_id)
            if player_rec and player_rec.get("id"):
                player_id = str(player_rec["id"])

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
    user_id = _to_int_or_none(user.get("id"))
    db = get_db()

    try:
        game_res = await run_db(
            lambda: db.table("games").select("player_limit, chat_id, status, entry_fee, price").eq("id", game_id).execute()
        )
        if not game_res.data:
            raise HTTPException(status_code=404, detail="Game not found")
        game = game_res.data[0]
        _ensure_game_open_for_signup(game)

        chat_id = game_chat_id(game)
        player_limit = game_player_limit(game)

        refunded_balance: float | None = None
        player_rec = await find_player_by_telegram(db, user_id, chat_id) if user_id is not None else None
        if player_rec:
            existing_res = await run_db(
                lambda: db.table("signups")
                .select("id, player_id, signup_status, payment_status")
                .eq("game_id", game_id)
                .eq("player_id", player_rec["id"])
                .execute()
            )
            target_signup = (existing_res.data or [None])[0]
            refunded_balance = await _refund_signup_deposit_if_charged(
                db=db,
                game=game,
                game_id=game_id,
                signup=target_signup,
                player_id=str(player_rec["id"]),
                notes=f"Возврат депозита при отмене записи в игре {game_id}",
            )
            await run_db(
                lambda: db.table("signups")
                .delete()
                .eq("game_id", game_id)
                .eq("player_id", player_rec["id"])
                .execute()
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
            await run_db(
                lambda: db.table("signups")
                .update({"signup_status": "confirmed"})
                .eq("id", promoted["id"])
                .execute()
            )
            await _try_charge_deposit_for_signup(
                db=db,
                game=game,
                game_id=game_id,
                signup_id=str(promoted["id"]),
                player_id=str(promoted.get("player_id") or ""),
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
    user_id = _to_int_or_none(user.get("id"))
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
        _ensure_game_open_for_signup(game)

        player_limit = game_player_limit(game)
        chat_id = game_chat_id(game)

        tg_obj = SimpleNamespace(**user)
        tg_name = format_tg_user_name(tg_obj) or "Участник"
        tg_username = (user.get("username") or "").strip().lstrip("@") or None

        player_id = None
        if user_id is not None:
            cache_tg_name(user_id, tg_name)
            player_rec = await find_player_by_telegram(db, user_id, chat_id)
            if player_rec:
                player_id = player_rec["id"]
                if tg_username and not player_rec.get("telegram_username"):
                    await run_db(
                        lambda: db.table("players")
                        .update({"telegram_username": tg_username})
                        .eq("id", player_id)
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
                    player_id = created_p.data[0]["id"]

        if not player_id:
            raise HTTPException(status_code=400, detail="Не удалось определить профиль игрока")

        existing_rows = [s for s in (signups_res.data or []) if str(s.get("player_id")) == str(player_id)]
        if existing_rows:
            existing_status = normalize_signup_status(existing_rows[0].get("signup_status"))
            if existing_status != "cancelled":
                existing_payment = (existing_rows[0].get("payment_status") or "unpaid").strip().lower()
                existing_payment = await _try_charge_deposit_for_signup(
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
            final_payment_status = await _try_charge_deposit_for_signup(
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