from __future__ import annotations

from datetime import datetime
import logging
import re
from typing import Any

from backend.core.db import get_db
from backend.modules.payments.parser import ALMATY_TZ, to_almaty
from backend.modules.payments.schemas import ParsedReceipt

logger = logging.getLogger(__name__)

RECEIPTS_STORE: dict[str, ParsedReceipt] = {}
USED_RECEIPT_NUMBERS_BY_GAME: dict[str, set[str]] = {}


def save_parsed_receipt(receipt: ParsedReceipt) -> None:
    RECEIPTS_STORE[receipt.receipt_id] = receipt


def get_parsed_receipt(receipt_id: str) -> ParsedReceipt | None:
    return RECEIPTS_STORE.get(receipt_id)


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
            "mark_receipt_number_used called without signup_id for game=%s receipt=%s; skipping bulk update",
            game_id,
            clean_num,
        )
        return

    db = get_db()
    try:
        db.table("signups").update({"paid_receipt_number": clean_num}).eq("id", signup_id).eq(
            "game_id", str(game_id)
        ).execute()
    except Exception as exc:
        logger.warning(
            "Failed to persist receipt_number=%s to signup=%s (game=%s): %s",
            clean_num,
            signup_id,
            game_id,
            exc,
        )


def _parse_cost_to_int(raw_cost: Any) -> int | None:
    if raw_cost is None or isinstance(raw_cost, bool):
        return None
    if isinstance(raw_cost, (int, float)):
        return int(raw_cost)
    digits = re.sub(r"[^\d]", "", str(raw_cost))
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


def _build_game_title(row: dict[str, Any]) -> str:
    loc = str(row.get("loc_name") or "").strip()
    date_str = str(row.get("date") or "").strip()
    time_start = str(row.get("time_start") or "").strip()[:5]
    parts = [p for p in (loc, date_str, time_start) if p]
    return " · ".join(parts) if parts else f"Игра {row.get('id')}"


def _resolve_player_name(row: dict[str, Any], users_by_id: dict[str, str]) -> str:
    for key in ("player_name", "user_name", "full_name", "display_name", "name"):
        val = str(row.get(key) or "").strip()
        if val:
            return val

    first = str(row.get("first_name") or "").strip()
    last = str(row.get("last_name") or "").strip()
    full = f"{first} {last}".strip()
    if full:
        return full

    uid = str(row["user_id"]).strip() if row.get("user_id") is not None else ""
    if uid and uid in users_by_id and users_by_id[uid]:
        return users_by_id[uid]

    username = str(row.get("username") or "").strip()
    if username:
        return username if username.startswith("@") else f"@{username}"

    return f"Участник {row.get('id')}"


def _load_users_map(db: Any, user_ids: set[str]) -> dict[str, str]:
    if not user_ids:
        return {}
    result: dict[str, str] = {}
    ids_list = list(user_ids)
    for table_name in ("users", "profiles", "players"):
        try:
            res = db.table(table_name).select("*").in_("id", ids_list).execute()
            for u in res.data or []:
                uid = str(u.get("id") or "").strip()
                if not uid:
                    continue
                name = (
                    str(
                        u.get("full_name")
                        or u.get("name")
                        or u.get("display_name")
                        or u.get("first_name")
                        or ""
                    ).strip()
                )
                if not name and u.get("username"):
                    uname = str(u["username"]).strip()
                    name = uname if uname.startswith("@") else f"@{uname}"
                if name and uid not in result:
                    result[uid] = name
        except Exception:
            continue
    return result


def load_active_games_with_signups() -> tuple[list[dict[str, Any]], dict[str, set[str]]]:
    db = get_db()
    used_by_game: dict[str, set[str]] = {
        gid: set(nums) for gid, nums in USED_RECEIPT_NUMBERS_BY_GAME.items()
    }

    games_res = (
        db.table("games")
        .select("*")
        .eq("status", "active")
        .order("created_at", desc=True)
        .execute()
    )
    game_rows = games_res.data or []
    if not game_rows:
        return [], used_by_game

    game_ids = [str(g["id"]) for g in game_rows if g.get("id") is not None]
    signups_by_game: dict[str, list[dict[str, Any]]] = {gid: [] for gid in game_ids}

    try:
        signups_res = db.table("signups").select("*").in_("game_id", game_ids).execute()
        signup_rows = signups_res.data or []

        user_ids = {
            str(s["user_id"]).strip()
            for s in signup_rows
            if s.get("user_id") is not None and str(s.get("user_id")).strip()
        }
        users_by_id = _load_users_map(db, user_ids)

        for s in signup_rows:
            gid = str(s.get("game_id"))
            if gid not in signups_by_game:
                continue
            receipt_num = s.get("paid_receipt_number") or s.get("receipt_number")
            if receipt_num:
                used_by_game.setdefault(gid, set()).add(str(receipt_num).strip())

            signups_by_game[gid].append(
                {
                    "signup_id": str(s.get("id")),
                    "user_id": str(s["user_id"]) if s.get("user_id") is not None else None,
                    "name": _resolve_player_name(s, users_by_id),
                    "is_paid": bool(s.get("is_paid", False)),
                }
            )
    except Exception as exc:
        logger.warning("Failed to load signups for active games: %s", exc)

    normalized_games: list[dict[str, Any]] = []
    for row in game_rows:
        gid = str(row["id"])
        status = str(row.get("status") or "").lower()
        normalized_games.append(
            {
                "id": gid,
                "title": _build_game_title(row),
                "organizer_name": str(row.get("org_name") or "").strip(),
                "created_at": _parse_dt(row.get("created_at")),
                "price": _parse_cost_to_int(row.get("cost")),
                "is_finished": status in {"finished", "completed", "closed", "cancelled"},
                "signups": signups_by_game.get(gid, []),
            }
        )

    return normalized_games, used_by_game


def persist_player_paid(signup_id: str, receipt_number: str) -> None:
    db = get_db()
    clean_num = str(receipt_number or "").strip()
    try:
        db.table("signups").update(
            {
                "is_paid": True,
                "paid_receipt_number": clean_num,
            }
        ).eq("id", signup_id).execute()
    except Exception:
        db.table("signups").update({"is_paid": True}).eq("id", signup_id).execute()