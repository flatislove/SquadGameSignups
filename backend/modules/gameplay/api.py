import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
import httpx
from pydantic import BaseModel, Field

from backend.core.auth import get_current_user, is_superuser, verify_chat_admin
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway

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
    raw = game.get("chat_id")
    return int(raw) if raw is not None else None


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


async def _check_game_admin_by_id(db, game_id: str, user_id: int | None) -> bool:
    if is_superuser(user_id):
        return True
    game_res = await _db(lambda: db.table("games").select("chat_id").eq("id", game_id).execute())
    if not game_res.data:
        return False
    return await _check_chat_admin(_game_chat_id(game_res.data[0]), user_id)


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


class MatchScoreUpdateSchema(BaseModel):
    team_a_score: int
    team_b_score: int
    match_status: str | None = None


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
        teams_res, lineups_res, signups_res = await asyncio.gather(
            _db(lambda: db.table("game_teams").select("*").eq("game_id", game_id).order("created_at").execute()),
            _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute()),
            _db(lambda: db.table("signups").select("*").eq("game_id", game_id).order("created_at").execute()),
        )
        teams = teams_res.data or []
        lineups = lineups_res.data or []
        signups = signups_res.data or []

        player_ids = [str(s["player_id"]) for s in signups if s.get("player_id")]
        players_map: dict[str, dict[str, Any]] = {}
        if player_ids:
            players_res = await _db(lambda: db.table("players").select("*").in_("id", player_ids).execute())
            for p in (players_res.data or []):
                players_map[str(p["id"])] = p

        players: list[dict[str, Any]] = []
        for s in signups:
            pid = str(s["player_id"]) if s.get("player_id") else None
            p_info = players_map.get(pid, {}) if pid else {}
            tg_id = p_info.get("telegram_id")
            name = (
                p_info.get("name")
                or (f"Игрок #{tg_id}" if tg_id is not None else "Игрок")
            )
            signup_status = _normalize_signup_status(s.get("signup_status"))
            payment_status = (s.get("payment_status") or "unpaid").strip().lower()
            players.append({
                "signup_id": s.get("id"),
                "player_id": pid,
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
            "teams": teams,
            "lineups": lineups,
            "players": players,
        }
    except Exception as e:
        logger.error("Error loading gameplay state for game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/teams")
async def create_or_update_team(
    payload: TeamCreateOrUpdateSchema,
    team_id: str | None = None,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    if not await _check_game_admin_by_id(db, payload.game_id, user.get("id")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    try:
        data: dict[str, Any] = {
            "game_id": payload.game_id,
            "name": payload.name.strip(),
        }

        if team_id:
            res = await _db(
                lambda: db.table("game_teams")
                .update(data)
                .eq("id", team_id)
                .eq("game_id", payload.game_id)
                .execute()
            )
            team = res.data[0] if res.data else {"id": team_id, **data}
        else:
            res = await _db(lambda: db.table("game_teams").insert(data).execute())
            team = res.data[0] if res.data else data

        return {"success": True, "team": team}
    except Exception as e:
        logger.error("Error saving team for game %s: %s", payload.game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/lineups")
async def assign_lineup(
    payload: LineupAssignSchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    if not await _check_game_admin_by_id(db, payload.game_id, user.get("id")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    try:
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
                "player_id": payload.player_id,
            }
            res = await _db(lambda: db.table("game_lineups").insert(row).execute())
            lineup = res.data[0] if res.data else row
            return {"success": True, "lineup": lineup}

        return {"success": True, "lineup": None}
    except Exception as e:
        logger.error("Error saving lineup for game %s: %s", payload.game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/matches")
async def create_match(
    payload: MatchCreateSchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    if not await _check_game_admin_by_id(db, payload.game_id, user.get("id")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    if payload.team_a_id == payload.team_b_id:
        raise HTTPException(status_code=400, detail="Команды матча должны различаться")

    try:
        row = {
            "game_id": payload.game_id,
            "team_a_id": payload.team_a_id,
            "team_b_id": payload.team_b_id,
            "match_order": payload.match_order,
            "set_number": payload.set_number,
            "team_a_score": 0,
            "team_b_score": 0,
            "match_status": "pending",
        }
        res = await _db(lambda: db.table("game_matches").insert(row).execute())
        match = res.data[0] if res.data else row
        return {"success": True, "match": match}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error creating match for game %s: %s", payload.game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/matches/{match_id}/score")
async def update_match_score(
    match_id: str,
    payload: MatchScoreUpdateSchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        m_res = await _db(lambda: db.table("game_matches").select("id, game_id").eq("id", match_id).execute())
        if not m_res.data:
            raise HTTPException(status_code=404, detail="Match not found")
        game_id = m_res.data[0]["game_id"]

        if not await _check_game_admin_by_id(db, game_id, user.get("id")):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

        update_data: dict[str, Any] = {
            "team_a_score": max(0, payload.team_a_score),
            "team_b_score": max(0, payload.team_b_score),
        }
        if payload.match_status is not None:
            status_val = payload.match_status.strip().lower()
            if status_val not in VALID_MATCH_STATUSES:
                raise HTTPException(status_code=422, detail="Некорректный match_status")
            update_data["match_status"] = status_val

        res = await _db(lambda: db.table("game_matches").update(update_data).eq("id", match_id).execute())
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

    db = get_db()
    try:
        row = {
            "chat_id": payload.chat_id,
            "title": payload.title.strip(),
            "points": float(payload.points),
        }
        res = await _db(lambda: db.table("community_actions").insert(row).execute())
        return {"success": True, "action": res.data[0] if res.data else row}
    except Exception as e:
        logger.error("Error creating community action: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/action-logs")
async def log_game_action(
    payload: ActionLogSchema,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    if not await _check_game_admin_by_id(db, payload.game_id, user.get("id")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    try:
        game_res = await _db(lambda: db.table("games").select("chat_id").eq("id", payload.game_id).execute())
        chat_id = _game_chat_id(game_res.data[0]) if game_res.data else None

        row = {
            "chat_id": chat_id,
            "game_id": payload.game_id,
            "match_id": payload.match_id,
            "action_id": payload.action_id,
            "player_id": payload.player_id,
            "details": payload.details or {},
        }
        res = await _db(lambda: db.table("game_action_logs").insert(row).execute())
        return {"success": True, "log": res.data[0] if res.data else row}
    except Exception as e:
        logger.error("Error logging action for game %s: %s", payload.game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")