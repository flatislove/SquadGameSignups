import asyncio
from datetime import datetime, timezone
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from backend.core.auth import get_current_user, is_superuser, verify_chat_admin
from backend.core.db import get_db
from backend.core.telegram_gateway import telegram_gateway

router = APIRouter(prefix="/api/match", tags=["match"])
logger = logging.getLogger(__name__)

VALID_MATCH_STATUSES = ("pending", "live", "finished")
LOCKED_GAME_STATUSES = ("closed", "cancelled")
DEFAULT_ACTION_POINTS = 1.0


async def _db(fn):
    return await asyncio.to_thread(fn)


def _game_chat_id(game: dict) -> int | None:
    raw = game.get("chat_id")
    return int(raw) if raw is not None else None


async def _get_game_record(db, game_id: str) -> dict[str, Any] | None:
    game_res = await _db(
        lambda: db.table("games").select("id, chat_id, status").eq("id", game_id).execute()
    )
    if not game_res.data:
        return None
    return game_res.data[0]


async def _get_game_chat_id(db, game_id: str) -> int | None:
    game = await _get_game_record(db, game_id)
    if not game:
        return None
    return _game_chat_id(game)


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
    chat_id = await _get_game_chat_id(db, game_id)
    return await _check_chat_admin(chat_id, user_id)


async def _ensure_game_writable(
    db,
    game_id: str,
    user_id: int | None,
    allow_closed_edit: bool = False,
) -> dict[str, Any]:
    game = await _get_game_record(db, game_id)
    if not game:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Game not found")

    if not await _check_chat_admin(_game_chat_id(game), user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin rights required")

    game_status = str(game.get("status") or "").strip().lower()
    if game_status == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cancelled game cannot be modified",
        )
    if game_status == "closed" and not allow_closed_edit:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Game is closed; use closed-day edit mode to modify records",
        )
    return game


class TeamCreateOrUpdateSchema(BaseModel):
    game_id: str
    name: str


class LineupAssignSchema(BaseModel):
    game_id: str
    team_id: str
    player_id: str


class LineupReplaceSchema(BaseModel):
    game_id: str
    old_player_id: str
    new_player_id: str
    team_id: str | None = None


class MatchCreateSchema(BaseModel):
    game_id: str
    team_a_id: str
    team_b_id: str
    match_order: int = 1
    set_number: int = 1
    show_score_on_screen: bool = True


class MatchScoreUpdateSchema(BaseModel):
    team_a_score: int
    team_b_score: int
    match_status: str | None = None
    show_score_on_screen: bool | None = None


class ActionLogSchema(BaseModel):
    game_id: str
    match_id: str | None = None
    action_id: str | None = None
    action_type: str | None = None
    actor_id: str | None = None
    player_id: str | None = None
    details: dict[str, Any] | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class CommunityActionSchema(BaseModel):
    chat_id: int
    title: str
    points: float | None = DEFAULT_ACTION_POINTS


async def _resolve_action_id(
    db,
    chat_id: int | None,
    action_id: str | None,
    action_type: str | None,
    extra_payload: dict[str, Any],
) -> str:
    if action_id:
        return str(action_id)

    title = (action_type or "").strip()
    if not title:
        raise HTTPException(status_code=422, detail="action_id or action_type is required")

    if chat_id is not None:
        existing = await _db(
            lambda: db.table("community_actions")
            .select("id, title")
            .eq("chat_id", chat_id)
            .execute()
        )
        for row in (existing.data or []):
            if (row.get("title") or "").strip().lower() == title.lower():
                return str(row["id"])

        raw_weight = extra_payload.get("weight", DEFAULT_ACTION_POINTS)
        try:
            points_val = float(raw_weight) if raw_weight is not None else DEFAULT_ACTION_POINTS
        except (TypeError, ValueError):
            points_val = DEFAULT_ACTION_POINTS

        created = await _db(
            lambda: db.table("community_actions")
            .insert({"chat_id": chat_id, "title": title, "points": points_val})
            .execute()
        )
        if created.data and created.data[0].get("id"):
            return str(created.data[0]["id"])

    raise HTTPException(status_code=422, detail="Unable to resolve action_id")


@router.get("/{game_id}/state")
async def get_match_state(game_id: str, user: dict = Depends(get_current_user)):
    db = get_db()
    try:
        game_check = await _db(lambda: db.table("games").select("id, chat_id").eq("id", game_id).execute())
        if not game_check.data:
            raise HTTPException(status_code=404, detail="Game not found")
        chat_id = _game_chat_id(game_check.data[0])

        teams_res, lineups_res, matches_res, actions_res, logs_res = await asyncio.gather(
            _db(lambda: db.table("game_teams").select("*").eq("game_id", game_id).order("created_at").execute()),
            _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute()),
            _db(lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()),
            _db(
                lambda: db.table("community_actions").select("*").eq("chat_id", chat_id).execute()
                if chat_id
                else type("obj", (), {"data": []})()
            ),
            _db(
                lambda: db.table("game_action_logs")
                .select("*")
                .eq("game_id", game_id)
                .order("created_at", desc=True)
                .limit(3)
                .execute()
            ),
        )

        logs_list = logs_res.data or []
        last_action = logs_list[0] if logs_list else None

        return {
            "teams": teams_res.data or [],
            "lineups": lineups_res.data or [],
            "matches": matches_res.data or [],
            "actions": actions_res.data or [],
            "logs": logs_list,
            "last_action": last_action,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error fetching match state for game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/actions")
async def get_match_actions(chat_id: int, user: dict = Depends(get_current_user)):
    db = get_db()
    try:
        actions_res = await _db(
            lambda: db.table("community_actions")
            .select("*")
            .eq("chat_id", chat_id)
            .execute()
        )
        return {"actions": actions_res.data or []}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error fetching actions for chat %s: %s", chat_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/teams")
async def create_or_update_match_team(
    payload: TeamCreateOrUpdateSchema,
    team_id: str | None = None,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="Team name must not be empty")

    try:
        data = {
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
                raise HTTPException(status_code=404, detail="Team not found")
        else:
            res = await _db(lambda: db.table("game_teams").insert(data).execute())
            if not res.data:
                raise HTTPException(status_code=500, detail="Failed to save team")

        return {"success": True, "team": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error saving match team: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/lineups")
async def assign_match_lineup(
    payload: LineupAssignSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    try:
        data = {
            "game_id": payload.game_id,
            "team_id": payload.team_id,
            "player_id": payload.player_id,
        }

        existing = await _db(
            lambda: db.table("game_lineups")
            .select("id")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.player_id)
            .execute()
        )
        if existing.data:
            lineup_id = existing.data[0]["id"]
            res = await _db(
                lambda: db.table("game_lineups")
                .update({"team_id": payload.team_id})
                .eq("id", lineup_id)
                .execute()
            )
        else:
            res = await _db(lambda: db.table("game_lineups").insert(data).execute())

        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to assign lineup")
        return {"success": True, "lineup": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error assigning lineup: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/lineups/replace")
async def replace_match_lineup(
    payload: LineupReplaceSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    try:
        existing = await _db(
            lambda: db.table("game_lineups")
            .select("*")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.old_player_id)
            .execute()
        )
        if not existing.data:
            raise HTTPException(status_code=404, detail="Old player lineup not found")

        old_lineup = existing.data[0]
        team_id = payload.team_id or old_lineup.get("team_id")

        new_existing = await _db(
            lambda: db.table("game_lineups")
            .select("id")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.new_player_id)
            .execute()
        )

        if new_existing.data:
            new_lineup_id = new_existing.data[0]["id"]
            res = await _db(
                lambda: db.table("game_lineups")
                .update({"team_id": team_id})
                .eq("id", new_lineup_id)
                .execute()
            )
            await _db(lambda: db.table("game_lineups").delete().eq("id", old_lineup["id"]).execute())
        else:
            res = await _db(
                lambda: db.table("game_lineups")
                .update({"player_id": payload.new_player_id, "team_id": team_id})
                .eq("id", old_lineup["id"])
                .execute()
            )

        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to replace lineup")
        res_updated = await _db(
            lambda: db.table("game_lineups")
            .select("*")
            .eq("game_id", payload.game_id)
            .eq("player_id", payload.new_player_id)
            .execute()
        )
        return {"success": True, "lineup": res_updated.data[0] if res_updated.data else res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error replacing lineup: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/matches")
async def create_match(
    payload: MatchCreateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    logger.info("POST /api/match/matches payload=%s user_id=%s", payload.model_dump(), user_id)

    if not payload.team_a_id or not payload.team_b_id or payload.team_a_id == payload.team_b_id:
        raise HTTPException(status_code=400, detail="Команды матча должны существовать и различаться")

    await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)

    try:
        teams_check = await _db(
            lambda: db.table("game_teams")
            .select("id")
            .eq("game_id", payload.game_id)
            .in_("id", [payload.team_a_id, payload.team_b_id])
            .execute()
        )
        found_ids = {str(t["id"]) for t in (teams_check.data or [])}
        if str(payload.team_a_id) not in found_ids or str(payload.team_b_id) not in found_ids:
            raise HTTPException(status_code=400, detail="Одна или обе команды не найдены в этой игре")

        data = {
            "game_id": payload.game_id,
            "team_a_id": payload.team_a_id,
            "team_b_id": payload.team_b_id,
            "match_order": payload.match_order,
            "set_number": payload.set_number,
            "team_a_score": 0,
            "team_b_score": 0,
            "show_score_on_screen": payload.show_score_on_screen,
            "match_status": "live",
        }

        res = await _db(lambda: db.table("game_matches").insert(data).execute())
        if not res.data:
            logger.error("POST /api/match/matches: empty insert response for data=%s", data)
            raise HTTPException(status_code=500, detail="Failed to create match")
        return {"success": True, "match": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error creating match: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/matches/{match_id}/score")
async def update_match_score(
    match_id: str,
    payload: MatchScoreUpdateSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    logger.info("PATCH /api/match/matches/%s/score payload=%s user_id=%s", match_id, payload.model_dump(), user_id)

    try:
        match_res = await _db(lambda: db.table("game_matches").select("*").eq("id", match_id).execute())
        if not match_res.data:
            raise HTTPException(status_code=404, detail="Match not found")
        match_obj = match_res.data[0]
        game_id = match_obj.get("game_id")

        await _ensure_game_writable(db, game_id, user_id, allow_closed_edit=allow_closed_edit)

        update_data: dict[str, Any] = {
            "team_a_score": max(0, payload.team_a_score),
            "team_b_score": max(0, payload.team_b_score),
        }
        if payload.show_score_on_screen is not None:
            update_data["show_score_on_screen"] = bool(payload.show_score_on_screen)

        if payload.match_status is not None:
            status_val = payload.match_status.strip().lower()
            if status_val not in VALID_MATCH_STATUSES:
                raise HTTPException(status_code=422, detail=f"Invalid match_status: {payload.match_status}")
            update_data["match_status"] = status_val
            if status_val == "finished" and not match_obj.get("finished_at"):
                update_data["finished_at"] = datetime.now(timezone.utc).isoformat()
            elif status_val != "finished":
                update_data["finished_at"] = None

        res = await _db(lambda: db.table("game_matches").update(update_data).eq("id", match_id).execute())
        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to update match score")
        return {"success": True, "match": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error updating match score for %s: %s", match_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/logs")
async def create_action_log(
    payload: ActionLogSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    logger.info("POST /api/match/logs payload=%s user_id=%s", payload.model_dump(), user_id)

    game = await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)
    chat_id = _game_chat_id(game)

    try:
        extra = payload.payload or {}
        resolved_action_id = await _resolve_action_id(
            db=db,
            chat_id=chat_id,
            action_id=payload.action_id,
            action_type=payload.action_type,
            extra_payload=extra,
        )
        resolved_player_id = payload.player_id or extra.get("player_id")
        merged_details: dict[str, Any] = {}
        if extra:
            merged_details.update(extra)
        if payload.details:
            merged_details.update(payload.details)
        if payload.action_type and "action_type" not in merged_details:
            merged_details["action_type"] = payload.action_type
        if payload.actor_id is not None and "actor_id" not in merged_details:
            merged_details["actor_id"] = payload.actor_id

        data = {
            "chat_id": chat_id,
            "game_id": payload.game_id,
            "match_id": payload.match_id,
            "action_id": resolved_action_id,
            "player_id": resolved_player_id,
            "details": merged_details,
        }

        res = await _db(lambda: db.table("game_action_logs").insert(data).execute())
        if not res.data:
            logger.error("POST /api/match/logs: empty insert response for data=%s", data)
            raise HTTPException(status_code=500, detail="Failed to log action")
        return {"success": True, "action_log": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error logging action: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/logs/undo")
async def undo_last_action_log(
    game_id: str,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, game_id, user_id, allow_closed_edit=allow_closed_edit)

    try:
        logs_res = await _db(
            lambda: db.table("game_action_logs")
            .select("*")
            .eq("game_id", game_id)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        if not logs_res.data:
            raise HTTPException(status_code=404, detail="No action logs found to undo")

        last_log = logs_res.data[0]
        await _db(lambda: db.table("game_action_logs").delete().eq("id", last_log["id"]).execute())
        return {"success": True, "undone_action": last_log}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error undoing last action log for game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/community-actions")
async def create_or_update_community_action(
    payload: CommunityActionSchema,
    action_id: str | None = None,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    user_id = user.get("id")

    clean_title = payload.title.strip()
    if not clean_title:
        raise HTTPException(status_code=422, detail="Action title must not be empty")

    if not await _check_chat_admin(payload.chat_id, user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin rights required")

    points_val = payload.points if payload.points is not None else DEFAULT_ACTION_POINTS
    data = {
        "chat_id": payload.chat_id,
        "title": clean_title,
        "points": points_val,
    }

    try:
        if action_id:
            existing_res = await _db(
                lambda: db.table("community_actions").select("id, chat_id").eq("id", action_id).execute()
            )
            if not existing_res.data:
                raise HTTPException(status_code=404, detail="Community action not found")
            existing_chat_id = existing_res.data[0].get("chat_id")
            if existing_chat_id is not None and not await _check_chat_admin(int(existing_chat_id), user_id):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin rights required")

            res = await _db(
                lambda: db.table("community_actions").update(data).eq("id", action_id).execute()
            )
        else:
            res = await _db(lambda: db.table("community_actions").insert(data).execute())

        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to save community action")
        return {"success": True, "community_action": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error saving community action: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/community-actions/{action_id}")
async def delete_community_action(action_id: str, user: dict = Depends(get_current_user)):
    db = get_db()
    user_id = user.get("id")

    try:
        action_res = await _db(
            lambda: db.table("community_actions").select("*").eq("id", action_id).execute()
        )
        if not action_res.data:
            raise HTTPException(status_code=404, detail="Community action not found")

        action_obj = action_res.data[0]
        chat_id = action_obj.get("chat_id")

        if not await _check_chat_admin(chat_id, user_id):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin rights required")

        await _db(
            lambda: db.table("game_action_logs").delete().eq("action_id", action_id).execute()
        )

        res = await _db(
            lambda: db.table("community_actions")
            .delete()
            .eq("id", action_id)
            .execute()
        )
        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to delete community action")
        return {"success": True, "deleted_id": action_id, "community_action": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error deleting community action %s: %s", action_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")