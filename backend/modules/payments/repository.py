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
FINISHED_GAME_STATUSES = frozenset({"finished", "completed", "closed", "cancelled"})
ACTIVE_QUERY_STATUSES = ["open", "live", "active"]


def save_parsed_receipt(receipt: ParsedReceipt) -> None:
    RECEIPTS_STORE[receipt.receipt_id] = receipt


def get_parsed_receipt(receipt_id: str) -> ParsedReceipt | None:
    return RECEIPTS_STORE.get(receipt_id)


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