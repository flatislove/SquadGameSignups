from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import hashlib
import hmac
import logging
import os
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field

from backend.api.match_common import _check_chat_admin, _db, _game_chat_id
from backend.core.auth import get_current_user
from backend.core.config import settings
from backend.core.db import get_db

router = APIRouter(prefix="/api/scoreboard", tags=["scoreboard"])
logger = logging.getLogger(__name__)

ONLINE_THRESHOLD_SECONDS = max(5, int(os.getenv("SCOREBOARD_ONLINE_SECONDS", "30")))


class ScoreboardRegisterSchema(BaseModel):
    id: str | None = None
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=256)
    active_game_id: str | None = None


class ScoreboardBindSchema(BaseModel):
    scoreboard_id: str = Field(min_length=1)
    game_id: str = Field(min_length=1)
    password: str | None = None


class ScoreboardUnbindSchema(BaseModel):
    scoreboard_id: str = Field(min_length=1)
    game_id: str | None = None


class ScoreboardHeartbeatSchema(BaseModel):
    scoreboard_id: str = Field(min_length=1)
    password: str | None = None


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_iso_dt(value: Any) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(raw)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def _is_online(last_seen_at: Any, now: datetime | None = None) -> bool:
    dt = _parse_iso_dt(last_seen_at)
    if not dt:
        return False
    ref = now or _utc_now()
    return (ref - dt).total_seconds() <= ONLINE_THRESHOLD_SECONDS


def _hash_password(password: str, salt: str | None = None) -> str:
    effective_salt = salt or (settings.SCOREBOARD_API_TOKEN or "scoreboard_salt")
    digest = hashlib.sha256(f"{effective_salt}:{password}".encode("utf-8")).hexdigest()
    return digest


def _verify_device_password(row: dict[str, Any], provided_password: str | None) -> bool:
    stored_hash = (
        row.get("password_hash")
        or row.get("pin_hash")
        or row.get("auth_hash")
        or ""
    )
    stored_plain = row.get("password") or row.get("pin") or ""

    if stored_hash:
        if not provided_password:
            return False
        candidate_hash = _hash_password(provided_password)
        raw_sha256 = hashlib.sha256(provided_password.encode("utf-8")).hexdigest()
        return hmac.compare_digest(str(stored_hash), candidate_hash) or hmac.compare_digest(
            str(stored_hash), raw_sha256
        )

    if stored_plain:
        if not provided_password:
            return False
        return hmac.compare_digest(str(stored_plain), provided_password)

    return True


def _verify_scoreboard_token(x_scoreboard_token: str | None) -> None:
    expected = (settings.SCOREBOARD_API_TOKEN or "").strip()
    if not expected:
        return
    provided = (x_scoreboard_token or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid scoreboard token",
        )


def _serialize_scoreboard(row: dict[str, Any], now: datetime | None = None) -> dict[str, Any]:
    ref = now or _utc_now()
    last_seen = row.get("last_seen_at")
    return {
        "id": str(row.get("id")),
        "name": str(row.get("name") or row.get("title") or "Табло"),
        "active_game_id": str(row["active_game_id"]) if row.get("active_game_id") else None,
        "last_seen_at": last_seen,
        "online": _is_online(last_seen, ref),
        "created_at": row.get("created_at"),
    }


async def _touch_scoreboard(db, scoreboard_id: str, now_iso: str) -> None:
    try:
        await _db(
            lambda: db.table("scoreboards")
            .update({"last_seen_at": now_iso})
            .eq("id", str(scoreboard_id))
            .execute()
        )
    except Exception as exc:
        logger.warning("Failed to update last_seen_at for scoreboard %s: %s", scoreboard_id, exc)


async def _get_scoreboard_by_id(db, scoreboard_id: str) -> dict[str, Any] | None:
    res = await _db(
        lambda: db.table("scoreboards")
        .select("*")
        .eq("id", str(scoreboard_id))
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


async def _get_game_by_id(db, game_id: str) -> dict[str, Any] | None:
    res = await _db(
        lambda: db.table("games")
        .select("id, chat_id, status, date, start_time, created_at")
        .eq("id", str(game_id))
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


async def _find_target_game(
    db,
    game_id: str | None,
    chat_id: int | None,
    scoreboard_row: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    if game_id:
        return await _get_game_by_id(db, str(game_id))

    bound_game_id = scoreboard_row.get("active_game_id") if scoreboard_row else None
    if bound_game_id:
        bound_game = await _get_game_by_id(db, str(bound_game_id))
        if bound_game and str(bound_game.get("status") or "").strip().lower() not in ("closed", "cancelled"):
            return bound_game

    if chat_id is not None:
        res = await _db(
            lambda: db.table("games")
            .select("id, chat_id, status, date, start_time, created_at")
            .eq("chat_id", int(chat_id))
            .in_("status", ["open", "live"])
            .order("created_at", desc=True)
            .limit(5)
            .execute()
        )
        rows = res.data or []
        if rows:
            live_game = next(
                (g for g in rows if str(g.get("status") or "").strip().lower() == "live"),
                None,
            )
            return live_game or rows[0]

    res = await _db(
        lambda: db.table("games")
        .select("id, chat_id, status, date, start_time, created_at")
        .eq("status", "live")
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


@router.get("/devices")
async def list_scoreboards(
    active_game_id: str | None = Query(default=None),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        query = db.table("scoreboards").select("*")
        if active_game_id:
            query = query.eq("active_game_id", str(active_game_id))
        res = await _db(lambda: query.order("created_at", desc=False).execute())
        now = _utc_now()
        items = [_serialize_scoreboard(row, now) for row in (res.data or [])]
        return {"scoreboards": items}
    except Exception as exc:
        logger.error("Error listing scoreboards: %s", exc, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/devices/register", status_code=status.HTTP_201_CREATED)
async def register_scoreboard(
    payload: ScoreboardRegisterSchema,
    x_scoreboard_token: str | None = Header(default=None),
):
    _verify_scoreboard_token(x_scoreboard_token)
    db = get_db()
    now_iso = _utc_now().isoformat()

    try:
        row: dict[str, Any] = {
            "name": payload.name.strip(),
            "password_hash": _hash_password(payload.password),
            "active_game_id": str(payload.active_game_id) if payload.active_game_id else None,
            "last_seen_at": now_iso,
        }
        if payload.id:
            row["id"] = str(payload.id).strip()

        res = await _db(lambda: db.table("scoreboards").insert(row).execute())
        created = res.data[0] if res.data else row
        return {"success": True, "scoreboard": _serialize_scoreboard(created)}
    except Exception as exc:
        logger.error("Error registering scoreboard: %s", exc, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/heartbeat")
async def heartbeat_scoreboard(
    payload: ScoreboardHeartbeatSchema,
    x_scoreboard_token: str | None = Header(default=None),
):
    _verify_scoreboard_token(x_scoreboard_token)
    db = get_db()

    try:
        sb = await _get_scoreboard_by_id(db, payload.scoreboard_id)
        if not sb:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Табло не найдено")

        if not _verify_device_password(sb, payload.password):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Неверный пароль табло")

        now_iso = _utc_now().isoformat()
        upd = await _db(
            lambda: db.table("scoreboards")
            .update({"last_seen_at": now_iso})
            .eq("id", str(payload.scoreboard_id))
            .execute()
        )
        updated_row = upd.data[0] if upd.data else {**sb, "last_seen_at": now_iso}
        return {"success": True, "scoreboard": _serialize_scoreboard(updated_row)}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Error processing scoreboard heartbeat %s: %s", payload.scoreboard_id, exc, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/bind")
async def bind_scoreboard_to_game(
    payload: ScoreboardBindSchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        sb = await _get_scoreboard_by_id(db, payload.scoreboard_id)
        if not sb:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Табло не найдено")

        game = await _get_game_by_id(db, payload.game_id)
        if not game:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Игра не найдена")

        if not await _check_chat_admin(_game_chat_id(game), user.get("id")):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

        if not _verify_device_password(sb, payload.password):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Неверный пароль табло")

        now_iso = _utc_now().isoformat()
        upd = await _db(
            lambda: db.table("scoreboards")
            .update({
                "active_game_id": str(payload.game_id),
                "last_seen_at": now_iso,
            })
            .eq("id", str(payload.scoreboard_id))
            .execute()
        )
        updated_row = upd.data[0] if upd.data else {**sb, "active_game_id": str(payload.game_id), "last_seen_at": now_iso}
        return {"success": True, "scoreboard": _serialize_scoreboard(updated_row)}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Error binding scoreboard %s to game %s: %s", payload.scoreboard_id, payload.game_id, exc, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/unbind")
async def unbind_scoreboard_from_game(
    payload: ScoreboardUnbindSchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        sb = await _get_scoreboard_by_id(db, payload.scoreboard_id)
        if not sb:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Табло не найдено")

        target_game_id = payload.game_id or (str(sb["active_game_id"]) if sb.get("active_game_id") else None)
        if target_game_id:
            game = await _get_game_by_id(db, target_game_id)
            if game and not await _check_chat_admin(_game_chat_id(game), user.get("id")):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

        upd = await _db(
            lambda: db.table("scoreboards")
            .update({"active_game_id": None})
            .eq("id", str(payload.scoreboard_id))
            .execute()
        )
        updated_row = upd.data[0] if upd.data else {**sb, "active_game_id": None}
        return {"success": True, "scoreboard": _serialize_scoreboard(updated_row)}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Error unbinding scoreboard %s: %s", payload.scoreboard_id, exc, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/state")
async def get_scoreboard_state(
    game_id: str | None = Query(default=None),
    chat_id: int | None = Query(default=None),
    scoreboard_id: str | None = Query(default=None),
    x_scoreboard_token: str | None = Header(default=None),
    x_scoreboard_id: str | None = Header(default=None),
):
    _verify_scoreboard_token(x_scoreboard_token)
    db = get_db()

    try:
        effective_sb_id = (scoreboard_id or x_scoreboard_id or "").strip() or None
        scoreboard_row: dict[str, Any] | None = None
        if effective_sb_id:
            scoreboard_row = await _get_scoreboard_by_id(db, effective_sb_id)
            if scoreboard_row:
                await _touch_scoreboard(db, effective_sb_id, _utc_now().isoformat())

        game = await _find_target_game(
            db,
            game_id=game_id,
            chat_id=chat_id,
            scoreboard_row=scoreboard_row,
        )
        if not game:
            return {
                "active": False,
                "show_score_on_screen": False,
                "poll_interval_seconds": settings.SCOREBOARD_POLL_INTERVAL_SECONDS,
                "scoreboard_id": effective_sb_id,
                "game_id": None,
                "match_id": None,
                "match_status": "idle",
                "set_number": 0,
                "team_a": {"id": None, "name": "A", "score": 0},
                "team_b": {"id": None, "name": "B", "score": 0},
            }

        gid = str(game["id"])
        teams_res, matches_res = await asyncio.gather(
            _db(lambda: db.table("game_teams").select("id, name").eq("game_id", gid).execute()),
            _db(
                lambda: db.table("game_matches")
                .select("*")
                .eq("game_id", gid)
                .order("match_order", desc=True)
                .limit(10)
                .execute()
            ),
        )

        teams_by_id = {
            str(t["id"]): str(t.get("name") or "").strip() or f"Команда {idx + 1}"
            for idx, t in enumerate(teams_res.data or [])
            if t.get("id") is not None
        }
        matches = matches_res.data or []
        live_match = next(
            (m for m in matches if str(m.get("match_status") or "").strip().lower() == "live"),
            None,
        )
        current_match = live_match or (matches[0] if matches else None)

        if not current_match:
            return {
                "active": False,
                "show_score_on_screen": False,
                "poll_interval_seconds": settings.SCOREBOARD_POLL_INTERVAL_SECONDS,
                "scoreboard_id": effective_sb_id,
                "game_id": gid,
                "game_status": game.get("status"),
                "match_id": None,
                "match_status": "idle",
                "set_number": 0,
                "team_a": {"id": None, "name": "A", "score": 0},
                "team_b": {"id": None, "name": "B", "score": 0},
            }

        team_a_id = str(current_match.get("team_a_id") or "")
        team_b_id = str(current_match.get("team_b_id") or "")
        m_status = str(current_match.get("match_status") or "idle").strip().lower()
        show_screen = bool(current_match.get("show_score_on_screen", True))

        return {
            "active": m_status == "live" and show_screen,
            "show_score_on_screen": show_screen,
            "poll_interval_seconds": settings.SCOREBOARD_POLL_INTERVAL_SECONDS,
            "scoreboard_id": effective_sb_id,
            "game_id": gid,
            "game_status": game.get("status"),
            "match_id": str(current_match["id"]),
            "match_status": m_status,
            "set_number": int(current_match.get("set_number") or 1),
            "team_a": {
                "id": team_a_id or None,
                "name": teams_by_id.get(team_a_id, "Команда А"),
                "score": max(0, int(current_match.get("team_a_score") or 0)),
            },
            "team_b": {
                "id": team_b_id or None,
                "name": teams_by_id.get(team_b_id, "Команда Б"),
                "score": max(0, int(current_match.get("team_b_score") or 0)),
            },
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Error building scoreboard state: %s", exc, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")