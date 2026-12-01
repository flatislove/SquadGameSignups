from __future__ import annotations

from datetime import datetime
import logging
import re
from typing import Any

from backend.core.db import get_db
from backend.modules.payments.parser import ALMATY_TZ, to_almaty
from backend.modules.payments.schemas import ParsedReceipt

logger = logging.getLogger(__name__)

INSUFFICIENT_DEPOSIT_MESSAGE = "Недостаточно средств на депозите"

MAX_STORED_RECEIPTS = 1000
RECEIPTS_STORE: dict[str, ParsedReceipt] = {}
USED_RECEIPT_NUMBERS_BY_GAME: dict[str, set[str]] = {}
FINISHED_GAME_STATUSES = frozenset({"finished", "completed", "closed", "cancelled"})
ACTIVE_QUERY_STATUSES = ["open", "live"]


class InsufficientDepositError(ValueError):
    def __init__(self, message: str = INSUFFICIENT_DEPOSIT_MESSAGE) -> None:
        super().__init__(message)


def _safe_money_float(val: Any, default: float = 0.0) -> float:
    if val is None or isinstance(val, bool):
        return float(default)
    if isinstance(val, (int, float)):
        num = float(val)
        return round(num, 2) if num == num and abs(num) != float("inf") else float(default)
    cleaned = str(val).replace(",", ".").strip()
    if not cleaned:
        return float(default)
    match = re.search(r"-?\d+(?:\.\d+)?", cleaned)
    if not match:
        return float(default)
    try:
        num = float(match.group(0))
        return round(num, 2) if num == num and abs(num) != float("inf") else float(default)
    except ValueError:
        return float(default)


def save_parsed_receipt(receipt: ParsedReceipt) -> None:
    if receipt.receipt_id not in RECEIPTS_STORE and len(RECEIPTS_STORE) >= MAX_STORED_RECEIPTS:
        oldest_key = next(iter(RECEIPTS_STORE))
        RECEIPTS_STORE.pop(oldest_key, None)
    RECEIPTS_STORE[receipt.receipt_id] = receipt


def get_parsed_receipt(receipt_id: str) -> ParsedReceipt | None:
    return RECEIPTS_STORE.get(receipt_id)


def get_player_deposit_balance(chat_id: int | str, player_id: str) -> float:
    db = get_db()
    try:
        res = (
            db.table("player_group_deposits")
            .select("balance")
            .eq("chat_id", int(chat_id))
            .eq("player_id", str(player_id))
            .limit(1)
            .execute()
        )
        if res.data:
            val = _safe_money_float(res.data[0].get("balance"), default=0.0)
            return 0.0 if val == 0.0 else val
    except Exception as exc:
        logger.warning(
            "Failed to get player deposit balance for chat=%s player=%s: %s",
            chat_id,
            player_id,
            exc,
        )
    return 0.0


def get_player_deposit_summary(chat_id: int | str, player_id: str) -> dict[str, Any]:
    db = get_db()
    c_id = int(chat_id)
    pid = str(player_id)

    balance = 0.0
    updated_at: str | None = None
    try:
        dep_res = (
            db.table("player_group_deposits")
            .select("balance, updated_at, created_at")
            .eq("chat_id", c_id)
            .eq("player_id", pid)
            .limit(1)
            .execute()
        )
        if dep_res.data:
            row = dep_res.data[0]
            val = _safe_money_float(row.get("balance"), default=0.0)
            balance = 0.0 if val == 0.0 else val
            updated_at = row.get("updated_at") or row.get("created_at")
    except Exception as exc:
        logger.warning(
            "Failed to load player_group_deposits summary for chat=%s player=%s: %s",
            c_id,
            pid,
            exc,
        )

    transactions: list[dict[str, Any]] = []
    try:
        tx_res = (
            db.table("deposit_transactions")
            .select("id, amount, balance_after, type, game_id, signup_id, notes, created_at")
            .eq("chat_id", c_id)
            .eq("player_id", pid)
            .order("created_at", desc=True)
            .execute()
        )
        transactions = list(tx_res.data or [])
    except Exception as exc:
        logger.warning(
            "Failed to load deposit_transactions for chat=%s player=%s: %s",
            c_id,
            pid,
            exc,
        )

    last_topup_at: str | None = None
    writeoffs: list[dict[str, Any]] = []
    for tx in transactions:
        tx_type = str(tx.get("type") or "").strip().lower()
        amt = _safe_money_float(tx.get("amount"), default=0.0)
        if not last_topup_at and (tx_type in ("deposit", "topup", "refund") or amt > 0):
            last_topup_at = tx.get("created_at")
        if tx_type in ("game_charge", "writeoff", "debit") or amt < 0:
            writeoffs.append(tx)

    return {
        "chat_id": c_id,
        "player_id": pid,
        "balance": balance,
        "deposit_balance": balance,
        "last_topup_at": last_topup_at or updated_at,
        "writeoffs": writeoffs,
        "transactions": transactions,
    }


def add_deposit_transaction(
    chat_id: int | str,
    player_id: str,
    amount: float,
    tx_type: str,
    game_id: str | None = None,
    signup_id: str | None = None,
    receipt_verification_id: str | None = None,
    notes: str | None = None,
) -> float:
    db = get_db()
    c_id = int(chat_id)
    pid = str(player_id)
    amt = _safe_money_float(amount, default=0.0)
    clean_tx_type = str(tx_type or "").strip()
    if not clean_tx_type:
        raise ValueError("Transaction type is required")

    try:
        existing = (
            db.table("player_group_deposits")
            .select("id, balance")
            .eq("chat_id", c_id)
            .eq("player_id", pid)
            .limit(1)
            .execute()
        )
        if existing.data:
            row = existing.data[0]
            row_id = row["id"]
            prev_balance = _safe_money_float(row.get("balance"), default=0.0)
            if amt < 0 and prev_balance + amt < -1e-9:
                raise InsufficientDepositError()
            new_balance = round(max(0.0, prev_balance + amt), 2)
            if new_balance == 0.0:
                new_balance = 0.0
            db.table("player_group_deposits").update({"balance": new_balance}).eq("id", row_id).execute()
        else:
            if amt < 0:
                raise InsufficientDepositError()
            new_balance = round(max(0.0, amt), 2)
            if new_balance == 0.0:
                new_balance = 0.0
            db.table("player_group_deposits").insert(
                {
                    "chat_id": c_id,
                    "player_id": pid,
                    "balance": new_balance,
                }
            ).execute()
    except InsufficientDepositError:
        raise
    except Exception as exc:
        logger.error(
            "Failed to update player_group_deposits for chat=%s player=%s: %s",
            c_id,
            pid,
            exc,
        )
        raise exc

    tx_data: dict[str, Any] = {
        "chat_id": c_id,
        "player_id": pid,
        "amount": amt,
        "balance_after": new_balance,
        "type": clean_tx_type,
        "notes": notes or "",
    }
    if game_id:
        tx_data["game_id"] = str(game_id)
    if signup_id:
        tx_data["signup_id"] = str(signup_id)
    if receipt_verification_id:
        tx_data["receipt_verification_id"] = str(receipt_verification_id)

    try:
        db.table("deposit_transactions").insert(tx_data).execute()
    except Exception as exc:
        logger.warning(
            "Failed to insert deposit_transaction for chat=%s player=%s: %s",
            c_id,
            pid,
            exc,
            exc_info=True,
        )

    return new_balance


def refund_deposit_transaction(
    chat_id: int | str,
    player_id: str,
    amount: float,
    game_id: str | None = None,
    signup_id: str | None = None,
    notes: str | None = None,
) -> float:
    refund_amt = round(_safe_money_float(amount, default=0.0), 2)
    if refund_amt <= 0.0:
        raise ValueError("Refund amount must be positive")
    return add_deposit_transaction(
        chat_id=chat_id,
        player_id=player_id,
        amount=refund_amt,
        tx_type="refund",
        game_id=game_id,
        signup_id=signup_id,
        notes=notes or "Возврат средств на депозит",
    )


def process_player_deposit_charge(
    chat_id: int | str,
    player_id: str,
    game_id: str,
    signup_id: str,
    entry_fee: float,
) -> tuple[bool, str, float]:
    fee = round(max(0.0, _safe_money_float(entry_fee, default=0.0)), 2)
    pid = str(player_id)
    gid = str(game_id)
    sid = str(signup_id)

    if fee <= 0.0:
        persist_player_paid(sid, "")
        return True, "approved", get_player_deposit_balance(chat_id, pid)

    current_balance = get_player_deposit_balance(chat_id, pid)
    if current_balance + 1e-9 >= fee:
        try:
            new_bal = add_deposit_transaction(
                chat_id=chat_id,
                player_id=pid,
                amount=-fee,
                tx_type="game_charge",
                game_id=gid,
                signup_id=sid,
                notes=f"Автосписание за игру {gid}",
            )
            persist_player_paid(sid, "")
            return True, "approved", new_bal
        except InsufficientDepositError:
            pass

    db = get_db()
    try:
        db.table("signups").update({"payment_status": "unpaid"}).eq("id", sid).execute()
    except Exception as exc:
        logger.warning("Failed to set signup %s payment_status to unpaid: %s", sid, exc)
    return False, "unpaid", current_balance


def process_receipt_auto_allocation(
    chat_id: int | str,
    player_id: str,
    amount: float,
    receipt_verification_id: str | None = None,
) -> tuple[float, list[dict[str, Any]]]:
    amt = _safe_money_float(amount, default=0.0)
    pid = str(player_id)
    if amt <= 0.0:
        return get_player_deposit_balance(chat_id, pid), []

    current_balance = add_deposit_transaction(
        chat_id=chat_id,
        player_id=pid,
        amount=amt,
        tx_type="deposit",
        receipt_verification_id=receipt_verification_id,
        notes="Пополнение депозита по чеку",
    )

    charged_signups: list[dict[str, Any]] = []
    db = get_db()

    try:
        games_res = (
            db.table("games")
            .select("id, chat_id, entry_fee, price, status, date, start_time, created_at")
            .eq("chat_id", int(chat_id))
            .in_("status", ACTIVE_QUERY_STATUSES)
            .execute()
        )
        active_games = games_res.data or []
        if not active_games:
            return current_balance, []

        active_games.sort(
            key=lambda g: (
                str(g.get("date") or ""),
                str(g.get("start_time") or ""),
                str(g.get("created_at") or ""),
            )
        )

        game_map: dict[str, float] = {}
        ordered_game_ids: list[str] = []
        for g in active_games:
            gid = str(g["id"])
            ordered_game_ids.append(gid)
            ef = _safe_money_float(g.get("entry_fee"), default=0.0)
            if ef <= 0.0:
                ef = _safe_money_float(g.get("price"), default=0.0)
            game_map[gid] = round(max(0.0, ef), 2)

        signups_res = (
            db.table("signups")
            .select("*")
            .eq("player_id", pid)
            .in_("game_id", ordered_game_ids)
            .execute()
        )

        signups_by_game: dict[str, dict[str, Any]] = {}
        for s in (signups_res.data or []):
            gid = str(s.get("game_id") or "")
            if not gid:
                continue
            st = str(s.get("signup_status") or "").strip().lower()
            prev = signups_by_game.get(gid)
            prev_st = str(prev.get("signup_status") or "").strip().lower() if prev else ""
            if prev is None or (prev_st not in ("confirmed", "main") and st in ("confirmed", "main", "")):
                signups_by_game[gid] = s

        running_balance = current_balance
        for gid in ordered_game_ids:
            s = signups_by_game.get(gid)
            if not s:
                continue

            signup_status = str(s.get("signup_status") or "").strip().lower()
            if signup_status not in ("confirmed", "main", ""):
                continue

            if _is_signup_paid(s):
                continue

            fee = game_map.get(gid, 0.0)
            sid = str(s["id"])
            if fee <= 0.0:
                persist_player_paid(sid, "")
                continue

            if running_balance + 1e-9 >= fee:
                running_balance = add_deposit_transaction(
                    chat_id=chat_id,
                    player_id=pid,
                    amount=-fee,
                    tx_type="game_charge",
                    game_id=gid,
                    signup_id=sid,
                    receipt_verification_id=receipt_verification_id,
                    notes=f"Автосписание за игру {gid} после пополнения депозита",
                )
                persist_player_paid(sid, "")
                charged_signups.append({"signup_id": sid, "game_id": gid, "fee": fee})

    except Exception as exc:
        logger.error(
            "Error in process_receipt_auto_allocation for chat=%s player=%s: %s",
            chat_id,
            pid,
            exc,
            exc_info=True,
        )

    final_balance = get_player_deposit_balance(chat_id, pid)
    return final_balance, charged_signups


def record_receipt_verification(
    chat_id: int | str,
    player_id: str | None,
    receipt_id: str,
    receipt_number: str,
    amount: float,
    status: str,
    raw_text: str = "",
) -> str | None:
    db = get_db()
    c_id = int(chat_id)
    clean_num = str(receipt_number or "").strip()
    clean_status = str(status or "").strip()

    try:
        if clean_num:
            existing = (
                db.table("receipt_verifications")
                .select("id")
                .eq("chat_id", c_id)
                .eq("receipt_number", clean_num)
                .limit(1)
                .execute()
            )
            if existing.data:
                return str(existing.data[0]["id"])

        data: dict[str, Any] = {
            "chat_id": c_id,
            "receipt_number": clean_num,
            "amount": _safe_money_float(amount, default=0.0),
            "status": clean_status,
            "raw_text": raw_text,
        }
        if player_id:
            data["player_id"] = str(player_id)
        res = db.table("receipt_verifications").insert(data).execute()
        if res.data:
            return str(res.data[0]["id"])
    except Exception as exc:
        err_str = str(exc)
        if "23505" in err_str or "uq_receipt_verifications_chat_number" in err_str:
            try:
                existing = (
                    db.table("receipt_verifications")
                    .select("id")
                    .eq("chat_id", c_id)
                    .eq("receipt_number", clean_num)
                    .limit(1)
                    .execute()
                )
                if existing.data:
                    return str(existing.data[0]["id"])
            except Exception:
                pass
        logger.warning("Failed to record receipt verification: %s", exc)
    return None


def is_receipt_number_globally_used(chat_id: int | str, receipt_number: str) -> bool:
    clean_num = str(receipt_number or "").strip()
    if not clean_num:
        return False
    db = get_db()
    try:
        res = (
            db.table("receipt_verifications")
            .select("id")
            .eq("chat_id", int(chat_id))
            .eq("receipt_number", clean_num)
            .eq("status", "accepted")
            .limit(1)
            .execute()
        )
        return bool(res.data)
    except Exception as exc:
        logger.warning("Failed to check global receipt number uniqueness: %s", exc)
    return False


def _extract_receipt_number_from_link(receipt_link: Any) -> str:
    raw = str(receipt_link or "").strip()
    if not raw:
        return ""
    if "receipt_number=" in raw:
        tail = raw.split("receipt_number=", 1)[1]
        return tail.split("&", 1)[0].strip()
    if raw.startswith("receipt:"):
        return raw.split(":", 1)[1].strip()
    return raw


def _is_signup_paid(row: dict[str, Any]) -> bool:
    payment_status = str(row.get("payment_status") or "").strip().lower()
    if payment_status:
        return payment_status == "approved"
    return bool(row.get("is_paid", False))


def mark_receipt_number_used(
    game_id: str,
    receipt_number: str,
    signup_id: str | None = None,
) -> None:
    clean_num = str(receipt_number or "").strip()
    if not clean_num:
        return

    USED_RECEIPT_NUMBERS_BY_GAME.setdefault(str(game_id), set()).add(clean_num)

    if not signup_id:
        logger.warning(
            "mark_receipt_number_used called without signup_id for game=%s receipt=%s; skipping update",
            game_id,
            clean_num,
        )
        return

    db = get_db()
    try:
        db.table("signups").update({"receipt_link": clean_num}).eq("id", signup_id).eq(
            "game_id", str(game_id)
        ).execute()
    except Exception as exc:
        logger.warning(
            "Failed to persist receipt_link=%s to signup=%s (game=%s): %s",
            clean_num,
            signup_id,
            game_id,
            exc,
        )


def _parse_price_to_int(raw_price: Any) -> int | None:
    if raw_price is None or isinstance(raw_price, bool):
        return None
    if isinstance(raw_price, (int, float)):
        return int(round(float(raw_price)))
    cleaned = str(raw_price).replace(",", ".").strip()
    match = re.search(r"\d+(?:\.\d+)?", cleaned)
    if match:
        return int(round(float(match.group(0))))
    digits = re.sub(r"[^\d]", "", cleaned)
    return int(digits) if digits else None


def _parse_dt(raw_dt: Any) -> datetime:
    if isinstance(raw_dt, datetime):
        return to_almaty(raw_dt)
    if isinstance(raw_dt, str) and raw_dt.strip():
        s = raw_dt.strip().replace("Z", "+00:00")
        try:
            return to_almaty(datetime.fromisoformat(s))
        except ValueError:
            pass
    return datetime.now(ALMATY_TZ)


def _build_game_title(row: dict[str, Any], venues_by_id: dict[str, str]) -> str:
    venue_id = str(row.get("venue_id") or "").strip()
    venue_name = venues_by_id.get(venue_id) or str(row.get("loc_name") or "").strip()
    date_str = str(row.get("date") or "").strip()
    start_time_raw = row.get("start_time") if row.get("start_time") is not None else row.get("time_start")
    start_time = str(start_time_raw or "").strip()[:5]
    parts = [p for p in (venue_name, date_str, start_time) if p]
    return " · ".join(parts) if parts else f"Игра {row.get('id')}"


def _resolve_player_name(row: dict[str, Any], player_info: dict[str, Any]) -> str:
    name_from_player = str(player_info.get("name") or "").strip()
    if name_from_player:
        return name_from_player

    for key in ("player_name", "user_name", "full_name", "display_name", "name"):
        val = str(row.get(key) or "").strip()
        if val:
            return val

    return f"Участник {row.get('id')}"


def _load_venues_map(db: Any, venue_ids: set[str]) -> dict[str, str]:
    if not venue_ids:
        return {}
    result: dict[str, str] = {}
    try:
        res = db.table("venues").select("id, name").in_("id", list(venue_ids)).execute()
        for v in res.data or []:
            vid = str(v.get("id") or "").strip()
            name = str(v.get("name") or "").strip()
            if vid and name:
                result[vid] = name
    except Exception as exc:
        logger.warning("Failed to load venues map: %s", exc)
    return result


def _load_players_map(db: Any, player_ids: set[str]) -> dict[str, dict[str, Any]]:
    if not player_ids:
        return {}
    result: dict[str, dict[str, Any]] = {}
    try:
        res = (
            db.table("players")
            .select("id, name, telegram_id, telegram_username")
            .in_("id", list(player_ids))
            .execute()
        )
        for p in res.data or []:
            pid = str(p.get("id") or "").strip()
            if not pid:
                continue
            name = str(p.get("name") or "").strip()
            if not name and p.get("telegram_username"):
                uname = str(p["telegram_username"]).strip().lstrip("@")
                name = f"@{uname}" if uname else ""
            result[pid] = {
                "name": name,
                "telegram_id": p.get("telegram_id"),
            }
    except Exception as exc:
        logger.warning("Failed to load players map: %s", exc)
    return result


def load_active_games_with_signups() -> tuple[list[dict[str, Any]], dict[str, set[str]]]:
    db = get_db()
    used_by_game: dict[str, set[str]] = {
        gid: set(nums) for gid, nums in USED_RECEIPT_NUMBERS_BY_GAME.items()
    }

    games_res = (
        db.table("games")
        .select("*")
        .in_("status", ACTIVE_QUERY_STATUSES)
        .order("created_at", desc=True)
        .execute()
    )
    game_rows = games_res.data or []
    if not game_rows:
        return [], used_by_game

    game_ids = [str(g["id"]) for g in game_rows if g.get("id") is not None]
    venue_ids = {
        str(g["venue_id"]).strip()
        for g in game_rows
        if g.get("venue_id") is not None and str(g.get("venue_id")).strip()
    }
    venues_by_id = _load_venues_map(db, venue_ids)

    signups_by_game: dict[str, list[dict[str, Any]]] = {gid: [] for gid in game_ids}

    try:
        signups_res = db.table("signups").select("*").in_("game_id", game_ids).execute()
        signup_rows = signups_res.data or []

        player_ids = {
            str(s["player_id"]).strip()
            for s in signup_rows
            if s.get("player_id") is not None and str(s.get("player_id")).strip()
        }
        players_by_id = _load_players_map(db, player_ids)

        for s in signup_rows:
            gid = str(s.get("game_id"))
            if gid not in signups_by_game:
                continue

            receipt_num = _extract_receipt_number_from_link(
                s.get("receipt_link") or s.get("paid_receipt_number") or s.get("receipt_number")
            )
            if receipt_num:
                used_by_game.setdefault(gid, set()).add(receipt_num)

            pid = str(s["player_id"]).strip() if s.get("player_id") is not None else ""
            p_info = players_by_id.get(pid, {})
            tg_id = p_info.get("telegram_id") if p_info.get("telegram_id") is not None else s.get("user_id")

            signups_by_game[gid].append(
                {
                    "signup_id": str(s.get("id")),
                    "player_id": pid or None,
                    "user_id": str(tg_id) if tg_id is not None else None,
                    "name": _resolve_player_name(s, p_info),
                    "is_paid": _is_signup_paid(s),
                    "payment_status": str(s.get("payment_status") or "unpaid"),
                }
            )
    except Exception as exc:
        logger.warning("Failed to load signups for active games: %s", exc)

    normalized_games: list[dict[str, Any]] = []
    for row in game_rows:
        gid = str(row["id"])
        status = str(row.get("status") or "").strip().lower()
        raw_price = row.get("price") if row.get("price") is not None else row.get("cost")
        raw_organizer = (
            row.get("organizer_name")
            if row.get("organizer_name") is not None
            else row.get("org_name")
        )
        normalized_games.append(
            {
                "id": gid,
                "chat_id": row.get("chat_id"),
                "status": status,
                "title": _build_game_title(row, venues_by_id),
                "organizer_name": str(raw_organizer or "").strip(),
                "created_at": _parse_dt(row.get("created_at")),
                "price": _parse_price_to_int(raw_price),
                "is_finished": status in FINISHED_GAME_STATUSES,
                "signups": signups_by_game.get(gid, []),
            }
        )

    return normalized_games, used_by_game


def persist_player_paid(signup_id: str, receipt_number: str) -> None:
    db = get_db()
    clean_num = str(receipt_number or "").strip()
    update_data: dict[str, Any] = {"payment_status": "approved"}
    if clean_num:
        update_data["receipt_link"] = clean_num
    db.table("signups").update(update_data).eq("id", signup_id).execute()