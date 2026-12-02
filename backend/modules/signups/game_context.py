from __future__ import annotations

import logging
import math
import re
from typing import Any

from fastapi import HTTPException, status

from backend.modules.payments.repository import (
    InsufficientDepositError,
    process_player_deposit_charge,
    refund_deposit_transaction,
)
from backend.modules.signups.helpers import (
    game_chat_id,
    normalize_signup_status,
    run_db,
)

logger = logging.getLogger(__name__)

VALID_PAYMENT_STATUSES = ("unpaid", "pending", "approved", "rejected")


def to_int_or_none(raw: object) -> int | None:
    if raw is None or isinstance(raw, bool):
        return None
    try:
        return int(str(raw).strip())
    except (TypeError, ValueError):
        return None


def ensure_game_open_for_signup(game: dict, allow_closed_edit: bool = False) -> None:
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


def parse_non_negative_float(raw: Any) -> float | None:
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


def extract_entry_fee(game: dict) -> float:
    ef = parse_non_negative_float(game.get("entry_fee"))
    if ef is not None and ef > 0.0:
        return ef
    price = parse_non_negative_float(game.get("price"))
    return price if price is not None else 0.0


async def resolve_venue_name(db, game: dict) -> str:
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


async def _hydrate_group_title(db, enriched: dict[str, Any], chat_id: int | None) -> None:
    if chat_id is None:
        return
    if str(enriched.get("chat_title") or enriched.get("group_title") or "").strip():
        return
    try:
        g_res = await run_db(
            lambda: db.table("groups")
            .select("title, name")
            .eq("chat_id", chat_id)
            .limit(1)
            .execute()
        )
        if g_res.data:
            g_row = g_res.data[0]
            title = str(g_row.get("title") or g_row.get("name") or f"Группа {chat_id}").strip()
            enriched["chat_title"] = title
            enriched["group_title"] = title
    except Exception as exc:
        logger.debug("Failed to load group title for chat %s: %s", chat_id, exc)


async def _hydrate_scoreboard_and_score(db, enriched: dict[str, Any], gid: str) -> None:
    scoreboard_info: dict[str, Any] | None = None
    sb_id = enriched.get("scoreboard_id")
    try:
        if sb_id is not None and str(sb_id).strip():
            sb_res = await run_db(
                lambda: db.table("scoreboards")
                .select("*")
                .eq("id", sb_id)
                .limit(1)
                .execute()
            )
            if sb_res.data:
                scoreboard_info = sb_res.data[0]
        elif gid:
            sb_by_game = await run_db(
                lambda: db.table("scoreboards")
                .select("*")
                .eq("game_id", gid)
                .limit(1)
                .execute()
            )
            if sb_by_game.data:
                scoreboard_info = sb_by_game.data[0]
    except Exception as exc:
        logger.debug("Failed to load scoreboard for game %s: %s", gid, exc)

    if scoreboard_info:
        enriched["scoreboard"] = scoreboard_info
        sb_code = (
            scoreboard_info.get("code")
            or scoreboard_info.get("pin")
            or scoreboard_info.get("slug")
            or scoreboard_info.get("id")
        )
        if sb_code is not None:
            enriched.setdefault("scoreboard_code", sb_code)

    current_score: Any = enriched.get("current_score") or enriched.get("score")
    if scoreboard_info and current_score is None:
        current_score = (
            scoreboard_info.get("current_score")
            or scoreboard_info.get("score")
            or scoreboard_info.get("sets_score")
        )
    if current_score is None and gid:
        try:
            m_res = await run_db(
                lambda: db.table("matches")
                .select("*")
                .eq("game_id", gid)
                .order("created_at", desc=True)
                .limit(1)
                .execute()
            )
            if m_res.data:
                m_row = m_res.data[0]
                if m_row.get("score") is not None:
                    current_score = m_row.get("score")
                elif m_row.get("score_a") is not None and m_row.get("score_b") is not None:
                    current_score = f"{m_row.get('score_a')}:{m_row.get('score_b')}"
        except Exception as exc:
            logger.debug("Failed to load live match score for game %s: %s", gid, exc)

    if current_score is not None:
        enriched["current_score"] = current_score
        enriched.setdefault("score", current_score)


async def enrich_game_metadata(db, game: dict[str, Any]) -> dict[str, Any]:
    enriched = dict(game)
    gid = str(enriched.get("id") or "").strip()
    chat_id = to_int_or_none(game_chat_id(enriched))

    enriched["venue_name"] = await resolve_venue_name(db, enriched)
    await _hydrate_group_title(db, enriched, chat_id)
    await _hydrate_scoreboard_and_score(db, enriched, gid)
    return enriched


async def _set_signup_payment_status(db, signup_id: str, payment_status: str) -> None:
    if payment_status not in VALID_PAYMENT_STATUSES:
        return
    await run_db(
        lambda: db.table("signups")
        .update({"payment_status": payment_status})
        .eq("id", str(signup_id))
        .execute()
    )


async def refund_signup_deposit_if_charged(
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

    chat_id = to_int_or_none(game_chat_id(game))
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
        raw_amt = parse_non_negative_float(abs(float(tx.get("amount") or 0.0))) or 0.0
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
        entry_fee = extract_entry_fee(game)
        if payment_status == "approved" and entry_fee > 0.0 and refunded_total <= 0.0:
            refund_amount = entry_fee
        else:
            return None

    return await run_db(
        lambda: refund_deposit_transaction(
            chat_id=chat_id,
            player_id=pid,
            amount=refund_amount,
            game_id=gid,
            signup_id=sid,
            notes=notes or f"Возврат за отмену записи в игре {gid}",
        )
    )


async def try_charge_deposit_for_signup(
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

    entry_fee = extract_entry_fee(game)
    if entry_fee <= 0 or not signup_id or not player_id:
        return normalized_payment

    chat_id = to_int_or_none(game_chat_id(game))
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
        await _set_signup_payment_status(db, str(signup_id), "unpaid")
        if strict_insufficient:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc) or "Недостаточно средств на депозите",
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
        await _set_signup_payment_status(db, str(signup_id), "approved")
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