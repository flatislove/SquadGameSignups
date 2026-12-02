from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
import httpx
from pydantic import BaseModel, Field

from backend.core.auth import get_current_user, is_superuser, verify_chat_admin
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway
from backend.modules.signups.game_context import enrich_game_metadata
from backend.modules.signups.helpers import (
    resolve_player_identity_key,
    schedule_background,
    sync_announcement_message,
)

router = APIRouter(prefix="/api/gameplay", tags=["gameplay"])
logger = logging.getLogger(__name__)

DB_MAX_RETRIES = 2
DB_RETRY_BACKOFF_SECONDS = 0.08
VALID_MATCH_STATUSES = ("pending", "live", "finished")


async def _db(fn, retries: int = DB_MAX_RETRIES):
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            return await asyncio.to_thread(fn)
        except (httpx.TransportError, OSError) as exc:
            last_exc = exc
            if attempt < retries:
                await asyncio.sleep(DB_RETRY_BACKOFF_SECONDS * (attempt + 1))
                continue
            raise
    if last_exc:
        raise last_exc


def _game_chat_id(game: dict) -> int | None:
    raw = game.get("chat_id") if game.get("chat_id") is not None else game.get("group_id")
    if raw is None or isinstance(raw, bool):
        return None
    try:
        return int(str(raw).strip())
    except (TypeError, ValueError):
        return None


def _safe_str(value: Any) -> str | None:
    if value is None:
        return None
    cleaned = str(value).strip()
    return cleaned if cleaned else None


def _normalize_signup_status(raw_status: str | None) -> str:
    val = (raw_status or "").strip().lower()
    if val in ("confirmed", "main"):
        return "confirmed"
    if val in ("reserve", "cancelled"):
        return val
    return "confirmed"


def _to_legacy_status(signup_status: str | None) -> str:
    normalized = _normalize_signup_status(signup_status)
    return "main" if normalized == "confirmed" else normalized


async def _get_game_record(db, game_id: str) -> dict[str, Any] | None:
    res = await _db(lambda: db.table("games").select("*").eq("id", game_id).limit(1).execute())
    return res.data[0] if res.data else None


async def _check_chat_admin(chat_id: int | None, user_id: int | None) -> bool:
    if is_superuser(user_id):
        return True
    bot = getattr(telegram_gateway, "_bot", None)
    if not chat_id or user_id is None or not bot:
        return False
    try:
        return bool(await verify_chat_admin(bot, int(chat_id), int(user_id)))
    except Exception as e:
        logger.warning("Failed to check admin rights for user %s in chat %s: %s", user_id, chat_id, e)
        return False


async def _ensure_game_writable(
    db,
    game_id: str,
    user_id: int | None,
    allow_closed_edit: bool = False,
) -> dict[str, Any]:
    game = await _get_game_record(db, game_id)
    if not game:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Игра не найдена")

    if not await _check_chat_admin(_game_chat_id(game), user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    game_status = str(game.get("status") or "").strip().lower()
    if game_status == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Отменённая игра недоступна для изменения",
        )
    can_edit_closed = bool(allow_closed_edit or game.get("is_editing_closed"))
    if game_status == "closed" and not can_edit_closed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Игровой день закрыт; изменение данных доступно только через режим правки закрытых дней",
        )
    return game


async def _resolve_player_key_in_game(db, game_id: str, raw_player_ref: str) -> str:
    ref = _safe_str(raw_player_ref)
    if not ref:
        return ""

    p_res = await _db(lambda: db.table("players").select("*").eq("id", ref).limit(1).execute())
    if p_res.data:
        return resolve_player_identity_key(p_res.data[0]) or ref

    try:
        tg_int = int(ref)
    except (TypeError, ValueError):
        tg_int = None

    if tg_int is not None:
        tg_res = await _db(
            lambda: db.table("players").select("*").eq("telegram_id", tg_int).limit(1).execute()
        )
        if tg_res.data:
            return resolve_player_identity_key(tg_res.data[0]) or ref

    s_res = await _db(lambda: db.table("signups").select("*").eq("game_id", game_id).execute())
    for s in (s_res.data or []):
        s_key = resolve_player_identity_key(s)
        if s_key and (s_key == ref or str(s.get("telegram_id") or "") == ref or str(s.get("user_id") or "") == ref):
            return s_key

    return ref


class TeamCreateOrUpdateSchema(BaseModel):
    game_id: str
    name: str


class LineupAssignSchema(BaseModel):
    game_id: str
    team_id: str | None = None
    player_id: str


class MatchCreateSchema(BaseModel):
    game_id: str
    team_a_id: str
    team_b_id: str
    match_order: int = 1
    set_number: int = 1
    show_score_on_screen: bool = True


class MatchScoreUpdateSchema(BaseModel):
    team_a_score: int = Field(ge=0)
    team_b_score: int = Field(ge=0)
    match_status: str | None = None
    show_score_on_screen: bool | None = None


class ActionLogSchema(BaseModel):
    game_id: str
    match_id: str | None = None
    action_id: str
    player_id: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)


class CommunityActionSchema(BaseModel):
    chat_id: int
    title: str
    points: float = 1.0


@router.get("/{game_id}/state")
async def get_gameplay_state(
    game_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        game_row = await _get_game_record(db, game_id)
        if not game_row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Игра не найдена")

        enriched_game, teams_res, lineups_res, signups_res, matches_res = await asyncio.gather(
            enrich_game_metadata(db, game_row),
            _db(lambda: db.table("game_teams").select("*").eq("game_id", game_id).order("created_at").execute()),
            _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute()),
            _db(lambda: db.table("signups").select("*").eq("game_id", game_id).order("created_at").execute()),
            _db(lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()),
        )
        teams = teams_res.data or []
        lineups = lineups_res.data or []
        signups = signups_res.data or []
        matches = matches_res.data or []

        player_ids: list[str] = []
        tg_ids: list[int] = []
        for s in signups:
            pid = _safe_str(s.get("player_id"))
            if pid and pid not in player_ids:
                player_ids.append(pid)
            raw_tg = s.get("telegram_id") if s.get("telegram_id") is not None else s.get("user_id")
            if raw_tg is not None and not isinstance(raw_tg, bool):
                try:
                    tg_val = int(str(raw_tg).strip())
                    if tg_val not in tg_ids:
                        tg_ids.append(tg_val)
                except (TypeError, ValueError):
                    pass

        players_by_id: dict[str, dict[str, Any]] = {}
        players_by_tg: dict[int, dict[str, Any]] = {}
        if player_ids:
            players_res = await _db(lambda: db.table("players").select("*").in_("id", player_ids).execute())
            for p in (players_res.data or []):
                p_key = _safe_str(p.get("id"))
                if p_key:
                    players_by_id[p_key] = p
                if p.get("telegram_id") is not None and not isinstance(p.get("telegram_id"), bool):
                    try:
                        players_by_tg[int(str(p["telegram_id"]).strip())] = p
                    except (TypeError, ValueError):
                        pass

        unmatched_tg = [uid for uid in tg_ids if uid not in players_by_tg]
        if unmatched_tg:
            tg_players_res = await _db(
                lambda: db.table("players").select("*").in_("telegram_id", unmatched_tg).execute()
            )
            for p in (tg_players_res.data or []):
                p_key = _safe_str(p.get("id"))
                if p_key:
                    players_by_id.setdefault(p_key, p)
                if p.get("telegram_id") is not None and not isinstance(p.get("telegram_id"), bool):
                    try:
                        players_by_tg.setdefault(int(str(p["telegram_id"]).strip()), p)
                    except (TypeError, ValueError):
                        pass

        players: list[dict[str, Any]] = []
        for s in signups:
            pid = _safe_str(s.get("player_id"))
            raw_tg = s.get("telegram_id") if s.get("telegram_id") is not None else s.get("user_id")
            tg_val: int | None = None
            if raw_tg is not None and not isinstance(raw_tg, bool):
                try:
                    tg_val = int(str(raw_tg).strip())
                except (TypeError, ValueError):
                    tg_val = None

            p_info: dict[str, Any] = {}
            if pid and pid in players_by_id:
                p_info = players_by_id[pid]
            elif tg_val is not None and tg_val in players_by_tg:
                p_info = players_by_tg[tg_val]

            tg_id = p_info.get("telegram_id") if p_info.get("telegram_id") is not None else tg_val
            resolved_key = resolve_player_identity_key(
                {
                    "id": pid or p_info.get("id"),
                    "player_id": pid,
                    "telegram_id": tg_id,
                    "user_id": s.get("user_id"),
                }
            )
            name = (
                _safe_str(p_info.get("name"))
                or _safe_str(s.get("user_name"))
                or (f"Игрок #{tg_id}" if tg_id is not None else (f"Участник ({resolved_key[:8]})" if resolved_key else "Игрок"))
            )
            signup_status = _normalize_signup_status(s.get("signup_status"))
            payment_status = (s.get("payment_status") or "unpaid").strip().lower()
            players.append({
                "signup_id": s.get("id"),
                "player_id": resolved_key or pid,
                "identity_key": resolved_key or pid,
                "user_id": tg_id,
                "telegram_id": tg_id,
                "name": name,
                "signup_status": signup_status,
                "status": _to_legacy_status(signup_status),
                "payment_status": payment_status,
                "is_paid": payment_status == "approved",
            })

        return {
            "game_id": game_id,
            "status": enriched_game.get("status"),
            "is_editing_closed": bool(enriched_game.get("is_editing_closed", False)),
            "venue_name": enriched_game.get("venue_name"),
            "chat_title": enriched_game.get("chat_title"),
            "scoreboard": enriched_game.get("scoreboard"),
            "current_score": enriched_game.get("current_score"),
            "game": enriched_game,
            "teams": teams,
            "lineups": lineups,
            "players": players,
            "matches": matches,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error loading gameplay state for game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{game_id}/matches")
async def list_game_matches(
    game_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    game_row = await _get_game_record(db, game_id)
    if not game_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Игра не найдена")

    res = await _db(
        lambda: db.table("game_matches")
        .select("*")
        .eq("game_id", game_id)
        .order("match_order", desc=False)
        .execute()
    )
    return {"matches": res.data or []}


@router.post("/teams")
async def create_or_update_team(
    payload: TeamCreateOrUpdateSchema,
    team_id: str | None = None,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    await _ensure_game_writable(db, payload.game_id, user.get("id"), allow_closed_edit=allow_closed_edit)

    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="Название команды не может быть пустым")

    try:
        data: dict[str, Any] = {
            "game_id": payload.game_id,
            "name": clean_name,
        }

        if team_id:
            res = await _db(
                lambda: db.table("game_teams")
                .update(data)
                .eq("id", team_id)
                .eq("game_id", payload.game_id)
                .execute()
            )
            if not res.data:
                raise HTTPException(status_code=404, detail="Команда не найдена")
            team = res.data[0]
        else:
            res = await _db(lambda: db.table("game_teams").insert(data).execute())
            if not res.data:
                raise HTTPException(status_code=500, detail="Не удалось создать команду")
            team = res.data[0]

        return {"success": True, "team": team}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error saving team for game %s: %s", payload.game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/lineups")
async def assign_lineup(
    payload: LineupAssignSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    await _ensure_game_writable(db, payload.game_id, user.get("id"), allow_closed_edit=allow_closed_edit)

    try:
        resolved_player_id = await _resolve_player_key_in_game(db, payload.game_id, payload.player_id)
        if not resolved_player_id:
            raise HTTPException(status_code=422, detail="Не указан идентификатор игрока")

        if payload.team_id:
            team_check = await _db(
                lambda: db.table("game_teams")
                .select("id")
                .eq("id", payload.team_id)
                .eq("game_id", payload.game_id)
                .execute()
            )
            if not team_check.data:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Команда не найдена в игре")

        await _db(
            lambda: db.table("game_lineups")
            .delete()
            .eq("game_id", payload.game_id)
            .eq("player_id", resolved_player_id)
            .execute()
        )
        if resolved_player_id != payload.player_id:
            await _db(
                lambda: db.table("game_lineups")
                .delete()
                .eq("game_id", payload.game_id)
                .eq("player_id", payload.player_id)
                .execute()
            )

        if payload.team_id:
            row = {
                "game_id": payload.game_id,
                "team_id": payload.team_id,
                "player_id": resolved_player_id,
            }
            res = await _db(lambda: db.table("game_lineups").insert(row).execute())
            lineup = res.data[0] if res.data else row
            return {"success": True, "lineup": lineup}

        return {"success": True, "lineup": None}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error saving lineup for game %s: %s", payload.game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/matches")
async def create_match(
    payload: MatchCreateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    await _ensure_game_writable(db, payload.game_id, user.get("id"), allow_closed_edit=allow_closed_edit)

    if payload.team_a_id == payload.team_b_id:
        raise HTTPException(status_code=400, detail="Команды матча должны различаться")

    try:
        teams_res = await _db(
            lambda: db.table("game_teams")
            .select("id")
            .eq("game_id", payload.game_id)
            .in_("id", [payload.team_a_id, payload.team_b_id])
            .execute()
        )
        found_ids = {str(t.get("id")) for t in (teams_res.data or [])}
        if {str(payload.team_a_id), str(payload.team_b_id)} - found_ids:
            raise HTTPException(status_code=400, detail="Одна или обе команды не относятся к этой игре")

        row = {
            "game_id": payload.game_id,
            "team_a_id": payload.team_a_id,
            "team_b_id": payload.team_b_id,
            "match_order": payload.match_order,
            "set_number": payload.set_number,
            "team_a_score": 0,
            "team_b_score": 0,
            "show_score_on_screen": payload.show_score_on_screen,
            "match_status": "pending",
        }
        res = await _db(lambda: db.table("game_matches").insert(row).execute())
        if not res.data:
            raise HTTPException(status_code=500, detail="Не удалось создать матч")
        return {"success": True, "match": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error creating match for game %s: %s", payload.game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/matches/{match_id}/score")
async def update_match_score(
    match_id: str,
    payload: MatchScoreUpdateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        m_res = await _db(
            lambda: db.table("game_matches").select("id, game_id, finished_at").eq("id", match_id).execute()
        )
        if not m_res.data:
            raise HTTPException(status_code=404, detail="Match not found")
        match_row = m_res.data[0]
        game_id = match_row["game_id"]

        await _ensure_game_writable(db, game_id, user.get("id"), allow_closed_edit=allow_closed_edit)

        update_data: dict[str, Any] = {
            "team_a_score": max(0, payload.team_a_score),
            "team_b_score": max(0, payload.team_b_score),
        }
        if payload.show_score_on_screen is not None:
            update_data["show_score_on_screen"] = bool(payload.show_score_on_screen)

        if payload.match_status is not None:
            status_val = payload.match_status.strip().lower()
            if status_val not in VALID_MATCH_STATUSES:
                raise HTTPException(status_code=422, detail="Некорректный match_status")
            update_data["match_status"] = status_val
            if status_val == "finished" and not match_row.get("finished_at"):
                update_data["finished_at"] = datetime.now(timezone.utc).isoformat()
            elif status_val != "finished":
                update_data["finished_at"] = None

        res = await _db(lambda: db.table("game_matches").update(update_data).eq("id", match_id).execute())
        schedule_background(sync_announcement_message(str(game_id)))
        return {"success": True, "match": res.data[0] if res.data else {"id": match_id, **update_data}}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error updating match score %s: %s", match_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/actions")
async def create_community_action(
    payload: CommunityActionSchema,
    user: dict = Depends(get_current_user),
):
    if not await _check_chat_admin(int(payload.chat_id), user.get("id")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    clean_title = payload.title.strip()
    if not clean_title:
        raise HTTPException(status_code=422, detail="Название действия не может быть пустым")

    db = get_db()
    try:
        row = {
            "chat_id": payload.chat_id,
            "title": clean_title,
            "points": float(payload.points),
        }
        res = await _db(lambda: db.table("community_actions").insert(row).execute())
        if not res.data:
            raise HTTPException(status_code=500, detail="Не удалось сохранить действие")
        return {"success": True, "action": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error creating community action: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/action-logs")
async def log_game_action(
    payload: ActionLogSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    game = await _ensure_game_writable(
        db, payload.game_id, user.get("id"), allow_closed_edit=allow_closed_edit
    )

    try:
        chat_id = _game_chat_id(game)
        resolved_player_id = (
            await _resolve_player_key_in_game(db, payload.game_id, payload.player_id)
            if payload.player_id
            else None
        )
        row = {
            "chat_id": chat_id,
            "game_id": payload.game_id,
            "match_id": payload.match_id,
            "action_id": payload.action_id,
            "player_id": resolved_player_id,
            "details": payload.details or {},
        }
        res = await _db(lambda: db.table("game_action_logs").insert(row).execute())
        if not res.data:
            raise HTTPException(status_code=500, detail="Не удалось записать лог действия")
        return {"success": True, "log": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error logging action for game %s: %s", payload.game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")