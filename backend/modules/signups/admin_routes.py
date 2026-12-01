from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.core.permissions import assert_self_or_admin, resolve_access_context
from backend.modules.signups.game_context import (
    VALID_PAYMENT_STATUSES,
    ensure_game_open_for_signup,
    refund_signup_deposit_if_charged,
    to_int_or_none,
    try_charge_deposit_for_signup,
)
from backend.modules.signups.helpers import (
    check_game_admin,
    find_player_by_telegram,
    game_chat_id,
    game_player_limit,
    normalize_signup_status,
    resolve_player_identity_key,
    run_db,
    schedule_background,
    sync_announcement_message,
    to_legacy_signup_status,
)
from backend.modules.signups.schemas import (
    AdminAddSignupSchema,
    AdminRemoveSignupSchema,
    PlayerCreateOrUpdateSchema,
    TogglePaySchema,
)

router = APIRouter()
logger = logging.getLogger(__name__)


async def _require_game_admin_context(
    game: dict,
    user_id: int | None,
    game_id: str,
    player_id: str | int | None = None,
):
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    ctx = await resolve_access_context(
        user_id=user_id,
        chat_id=to_int_or_none(game_chat_id(game)),
        game_id=str(game_id),
        player_id=player_id,
    )
    if not ctx.is_admin and not await check_game_admin(game, user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin rights required")
    return ctx


@router.post("/admin-add")
async def admin_add_signup(payload: AdminAddSignupSchema, user: dict = Depends(get_current_user)):
    user_id = to_int_or_none(user.get("id"))
    db = get_db()

    try:
        game_res = await run_db(lambda: db.table("games").select("*").eq("id", payload.game_id).execute())
        if not game_res.data:
            raise HTTPException(status_code=404, detail="Game not found")
        game = game_res.data[0]
        ensure_game_open_for_signup(game)

        chat_id = game_chat_id(game)
        await _require_game_admin_context(
            game=game,
            user_id=user_id,
            game_id=str(payload.game_id),
            player_id=payload.player_id,
        )

        player_record = None
        if payload.player_id:
            p_res = await run_db(
                lambda: db.table("players").select("*").eq("id", str(payload.player_id)).execute()
            )
            if p_res.data:
                player_record = p_res.data[0]
            else:
                tg_lookup = to_int_or_none(payload.player_id)
                if tg_lookup is not None:
                    player_record = await find_player_by_telegram(db, tg_lookup, chat_id)
            if not player_record:
                raise HTTPException(status_code=404, detail="Игрок не найден в базе")
        else:
            validated = PlayerCreateOrUpdateSchema(
                name=payload.name or "",
                gender=payload.gender or "unknown",
                chat_id=chat_id,
                telegram_id=payload.telegram_id,
                telegram_username=payload.telegram_username,
            )
            if validated.telegram_id is not None:
                player_record = await find_player_by_telegram(db, int(validated.telegram_id), chat_id)
            if not player_record:
                ins = await run_db(
                    lambda: db.table("players")
                    .insert(
                        {
                            "chat_id": chat_id,
                            "name": validated.name,
                            "gender": validated.gender,
                            "telegram_id": validated.telegram_id,
                            "telegram_username": validated.telegram_username,
                        }
                    )
                    .execute()
                )
                if ins.data:
                    player_record = ins.data[0]
                elif validated.telegram_id is not None:
                    player_record = {
                        "id": str(validated.telegram_id),
                        "chat_id": chat_id,
                        "name": validated.name,
                        "gender": validated.gender,
                        "telegram_id": validated.telegram_id,
                        "telegram_username": validated.telegram_username,
                    }
                else:
                    raise HTTPException(status_code=500, detail="Не удалось создать игрока в базе")

        resolved_player_id = resolve_player_identity_key(player_record)
        if not resolved_player_id:
            raise HTTPException(status_code=400, detail="Не удалось определить идентификатор игрока")
        resolved_tg_id = to_int_or_none(player_record.get("telegram_id"))

        signups_res = await run_db(lambda: db.table("signups").select("*").eq("game_id", payload.game_id).execute())
        existing_signups = signups_res.data or []

        matching = [
            s for s in existing_signups
            if (resolve_player_identity_key(s) == resolved_player_id)
            or (resolved_tg_id is not None and to_int_or_none(s.get("telegram_id")) == resolved_tg_id)
        ]
        if matching and normalize_signup_status(matching[0].get("signup_status")) != "cancelled":
            raise HTTPException(status_code=400, detail="Этот игрок уже есть в списке матча")

        player_limit = game_player_limit(game)
        active_signups = [
            s for s in existing_signups
            if normalize_signup_status(s.get("signup_status")) != "cancelled"
        ]
        main_count = sum(1 for s in active_signups if normalize_signup_status(s.get("signup_status")) == "confirmed")
        signup_status = "confirmed" if main_count < player_limit else "reserve"

        payment_status = (
            payload.payment_status.strip().lower()
            if payload.payment_status
            else ("approved" if payload.is_paid else "unpaid")
        )
        if payment_status not in VALID_PAYMENT_STATUSES:
            raise HTTPException(status_code=422, detail="Некорректный payment_status")

        target_signup_id = None
        if matching:
            target_signup_id = str(matching[0]["id"])
            await run_db(
                lambda: db.table("signups")
                .update({"signup_status": signup_status, "payment_status": payment_status})
                .eq("id", target_signup_id)
                .execute()
            )
        else:
            ins_s = await run_db(
                lambda: db.table("signups")
                .insert(
                    {
                        "game_id": payload.game_id,
                        "player_id": resolved_player_id,
                        "telegram_id": resolved_tg_id,
                        "signup_status": signup_status,
                        "payment_status": payment_status,
                    }
                )
                .execute()
            )
            if ins_s.data:
                target_signup_id = str(ins_s.data[0]["id"])

        if target_signup_id and payment_status == "unpaid" and signup_status == "confirmed":
            payment_status = await try_charge_deposit_for_signup(
                db=db,
                game=game,
                game_id=str(payload.game_id),
                signup_id=target_signup_id,
                player_id=resolved_player_id,
                signup_status=signup_status,
                current_payment_status=payment_status,
            )

        schedule_background(sync_announcement_message(payload.game_id))
        return {
            "success": True,
            "signup_status": signup_status,
            "status": to_legacy_signup_status(signup_status),
            "payment_status": payment_status,
            "is_paid": payment_status == "approved",
            "player": player_record,
        }

    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=422, detail=str(ve))
    except Exception as e:
        logger.error("Error in admin_add_signup for game %s: %s", payload.game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/{signup_id}/pay")
async def toggle_signup_payment(signup_id: str, payload: TogglePaySchema, user: dict = Depends(get_current_user)):
    user_id = to_int_or_none(user.get("id"))
    db = get_db()

    try:
        s_res = await run_db(
            lambda: db.table("signups")
            .select("id, game_id, player_id, telegram_id, payment_status")
            .eq("id", signup_id)
            .execute()
        )
        if not s_res.data:
            raise HTTPException(status_code=404, detail="Signup not found")
        signup = s_res.data[0]
        target_player_key = resolve_player_identity_key(signup) or signup.get("player_id")

        game_res = await run_db(lambda: db.table("games").select("*").eq("id", signup["game_id"]).execute())
        if not game_res.data:
            raise HTTPException(status_code=404, detail="Game not found")
        game = game_res.data[0]
        ensure_game_open_for_signup(game)

        ctx = await _require_game_admin_context(
            game=game,
            user_id=user_id,
            game_id=str(signup["game_id"]),
            player_id=target_player_key,
        )
        assert_self_or_admin(ctx, target_player_key)

        if payload.payment_status is not None:
            payment_status = payload.payment_status.strip().lower()
            if payment_status not in VALID_PAYMENT_STATUSES:
                raise HTTPException(status_code=422, detail="Некорректный payment_status")
        elif payload.is_paid is not None:
            payment_status = "approved" if payload.is_paid else "unpaid"
        else:
            raise HTTPException(status_code=422, detail="Не передан is_paid или payment_status")

        update_payload = {"payment_status": payment_status}
        if payment_status == "unpaid":
            update_payload["receipt_link"] = None

        await run_db(lambda: db.table("signups").update(update_payload).eq("id", signup_id).execute())
        return {
            "success": True,
            "payment_status": payment_status,
            "is_paid": payment_status == "approved",
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error toggling payment for signup %s: %s", signup_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/{signup_id}/admin-remove")
async def admin_remove_signup(
    signup_id: str,
    refund_to_deposit: bool | None = Query(default=None),
    payload: AdminRemoveSignupSchema | None = None,
    user: dict = Depends(get_current_user),
):
    user_id = to_int_or_none(user.get("id"))
    db = get_db()

    try:
        s_res = await run_db(
            lambda: db.table("signups")
            .select("id, game_id, player_id, telegram_id, signup_status, payment_status")
            .eq("id", signup_id)
            .execute()
        )
        if not s_res.data:
            raise HTTPException(status_code=404, detail="Signup not found")
        signup = s_res.data[0]
        game_id = signup["game_id"]
        target_player_key = resolve_player_identity_key(signup) or str(signup.get("player_id") or "")

        game_res, all_res = await asyncio.gather(
            run_db(lambda: db.table("games").select("player_limit, chat_id, status, entry_fee, price").eq("id", game_id).execute()),
            run_db(
                lambda: db.table("signups")
                .select("id, player_id, telegram_id, signup_status, payment_status")
                .eq("game_id", game_id)
                .order("created_at", desc=False)
                .execute()
            ),
        )

        if not game_res.data:
            raise HTTPException(status_code=404, detail="Game not found")
        game = game_res.data[0]
        ensure_game_open_for_signup(game)

        await _require_game_admin_context(
            game=game,
            user_id=user_id,
            game_id=str(game_id),
            player_id=target_player_key,
        )

        body_refund = (
            payload.refund_to_deposit
            if payload is not None and payload.refund_to_deposit is not None
            else (payload.return_to_deposit if payload is not None else None)
        )
        should_refund = refund_to_deposit if refund_to_deposit is not None else (
            body_refund if body_refund is not None else True
        )

        refunded_balance: float | None = None
        if should_refund:
            refunded_balance = await refund_signup_deposit_if_charged(
                db=db,
                game=game,
                game_id=str(game_id),
                signup=signup,
                player_id=target_player_key or None,
                notes=f"Возврат депозита администратором при снятии в игре {game_id}",
            )

        await run_db(lambda: db.table("signups").delete().eq("id", signup_id).execute())

        player_limit = game_player_limit(game)
        remaining = [
            dict(s) for s in (all_res.data or [])
            if str(s.get("id")) != str(signup_id)
            and normalize_signup_status(s.get("signup_status")) != "cancelled"
        ]
        main_list = [s for s in remaining if normalize_signup_status(s.get("signup_status")) == "confirmed"]
        reserve_list = [s for s in remaining if normalize_signup_status(s.get("signup_status")) == "reserve"]

        promoted_payment_status = None
        if len(main_list) < player_limit and reserve_list:
            promoted = reserve_list[0]
            promoted_pid = resolve_player_identity_key(promoted) or str(promoted.get("player_id") or "")
            await run_db(
                lambda: db.table("signups")
                .update({"signup_status": "confirmed"})
                .eq("id", promoted["id"])
                .execute()
            )
            promoted_payment_status = await try_charge_deposit_for_signup(
                db=db,
                game=game,
                game_id=str(game_id),
                signup_id=str(promoted["id"]),
                player_id=promoted_pid,
                signup_status="confirmed",
                current_payment_status=str(promoted.get("payment_status") or "unpaid"),
            )

        schedule_background(sync_announcement_message(game_id))
        resp = {
            "success": True,
            "promoted_payment_status": promoted_payment_status,
        }
        if refunded_balance is not None:
            resp["deposit_balance"] = refunded_balance
        return resp

    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error removing signup %s: %s", signup_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")