from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from typing import Any
from backend.core.auth import get_current_user, verify_chat_admin, is_superuser
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway
import asyncio
import httpx
import logging

router = APIRouter(prefix="/api/gameplay", tags=["gameplay"])
logger = logging.getLogger(__name__)


async def _db(fn, retries: int = 2):
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            return await asyncio.to_thread(fn)
        except (httpx.TransportError, OSError) as exc:
            last_exc = exc
            if attempt < retries:
                await asyncio.sleep(0.08 * (attempt + 1))
                continue
            raise
    if last_exc:
        raise last_exc


async def _check_game_admin_by_id(db, game_id: str, user_id: int | None) -> bool:
    if is_superuser(user_id):
        return True
    game_res = await _db(lambda: db.table("games").select("group_id").eq("id", game_id).execute())
    if not game_res.data:
        return False
    game = game_res.data[0]
    chat_id = game.get("group_id")
    bot = getattr(telegram_gateway, "_bot", None)
    if not chat_id or user_id is None or not bot:
        return False
    try:
        return bool(await verify_chat_admin(bot, int(chat_id), int(user_id)))
    except Exception as e:
        logger.warning(f"Failed to check admin rights for user {user_id} in chat {chat_id}: {e}")
        return False


class TeamCreateOrUpdateSchema(BaseModel):
    game_id: str
    name: str
    color: str | None = None


class LineupAssignSchema(BaseModel):
    game_id: str
    team_id: str | None = None
    player_id: str


class MatchCreateSchema(BaseModel):
    game_id: str
    left_team_id: str
    right_team_id: str


class MatchScoreUpdateSchema(BaseModel):
    left_score: int
    right_score: int
    status: str | None = None


class ActionLogSchema(BaseModel):
    game_id: str
    match_id: str | None = None
    action_type: str
    payload: dict[str, Any] = Field(default_factory=dict)


class CommunityActionSchema(BaseModel):
    chat_id: int
    title: str
    description: str | None = None
    is_active: bool = True


@router.get("/{game_id}/state")
async def get_gameplay_state(
    game_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        teams_res = await _db(lambda: db.table("game_teams").select("*").eq("game_id", game_id).execute())
        teams = teams_res.data or []

        lineups_res = await _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute())
        lineups = lineups_res.data or []

        signups_res = await _db(lambda: db.table("signups").select("*").eq("game_id", game_id).execute())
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
            name = (
                p_info.get("name")
                or s.get("user_name")
                or s.get("name")
                or (f"Игрок #{s.get('user_id')}" if s.get("user_id") is not None else "Игрок")
            )
            players.append({
                "signup_id": s.get("id"),
                "player_id": pid,
                "user_id": s.get("user_id"),
                "name": name,
                "status": s.get("status"),
                "is_paid": bool(s.get("is_paid", False)),
            })

        return {
            "game_id": game_id,
            "teams": teams,
            "lineups": lineups,
            "players": players,
        }
    except Exception as e:
        logger.error(f"Error loading gameplay state for game {game_id}: {e}", exc_info=True)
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
        if payload.color is not None:
            data["color"] = payload.color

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
        logger.error(f"Error saving team for game {payload.game_id}: {e}", exc_info=True)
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
        logger.error(f"Error saving lineup for game {payload.game_id}: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")