from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.core.permissions import resolve_access_context
from backend.modules.gameplay.common import (
    ACTIVE_MATCH_SUBSTITUTIONS,
    DEFAULT_ACTION_POINTS,
    _check_chat_admin,
    _db,
    _ensure_game_writable,
    _game_chat_id,
    _resolve_action_id,
)

router = APIRouter(tags=["match-logs"])
logger = logging.getLogger(__name__)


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


async def _require_game_stats_access(game_id: str, user: dict[str, Any]) -> None:
    raw_user_id = user.get("id")
    if raw_user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    ctx = await resolve_access_context(user_id=int(raw_user_id), game_id=str(game_id))
    if not ctx.is_stats:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для записи или отмены действий матча",
        )


async def _require_chat_admin_access(chat_id: int | str | None, user: dict[str, Any]) -> None:
    raw_user_id = user.get("id")
    if raw_user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    parsed_chat_id: int | None = None
    if chat_id is not None:
        try:
            parsed_chat_id = int(chat_id)
        except (TypeError, ValueError):
            parsed_chat_id = None
    ctx = await resolve_access_context(user_id=int(raw_user_id), chat_id=parsed_chat_id)
    if ctx.is_admin:
        return
    if parsed_chat_id is not None and await _check_chat_admin(parsed_chat_id, int(raw_user_id)):
        return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin rights required")


async def _resolve_default_live_match_id(db, game_id: str) -> str | None:
    res = await _db(
        lambda: db.table("game_matches")
        .select("id, match_status, match_order")
        .eq("game_id", game_id)
        .eq("match_status", "live")
        .order("match_order", desc=True)
        .limit(1)
        .execute()
    )
    if res.data and res.data[0].get("id"):
        return str(res.data[0]["id"])
    return None


async def _load_game_meta(db, game_id: str) -> dict[str, Any] | None:
    try:
        res = await _db(
            lambda: db.table("games")
            .select("id, chat_id, status, is_editing_closed")
            .eq("id", game_id)
            .execute()
        )
    except Exception as exc:
        err_text = str(exc).lower()
        if "is_editing_closed" not in err_text and "42703" not in err_text and "column" not in err_text:
            raise
        res = await _db(
            lambda: db.table("games")
            .select("id, chat_id, status")
            .eq("id", game_id)
            .execute()
        )
    if not res.data:
        return None
    row = dict(res.data[0])
    row.setdefault("is_editing_closed", False)
    return row


@router.get("/{game_id}/state")
async def get_match_state(
    game_id: str,
    match_id: str | None = Query(default=None),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    try:
        game_row = await _load_game_meta(db, game_id)
        if not game_row:
            raise HTTPException(status_code=404, detail="Game not found")
        chat_id = _game_chat_id(game_row)

        teams_res, lineups_res, matches_res, actions_res = await asyncio.gather(
            _db(lambda: db.table("game_teams").select("*").eq("game_id", game_id).order("created_at").execute()),
            _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute()),
            _db(lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()),
            _db(
                lambda: db.table("community_actions").select("*").eq("chat_id", chat_id).execute()
                if chat_id is not None
                else type("obj", (), {"data": []})()
            ),
        )

        matches_list = matches_res.data or []
        live_matches = [
            m for m in matches_list if str(m.get("match_status") or "").strip().lower() == "live"
        ]
        effective_match_id = match_id or (str(live_matches[-1]["id"]) if live_matches else None)

        if effective_match_id:
            logs_res = await _db(
                lambda: db.table("game_action_logs")
                .select("*")
                .eq("game_id", game_id)
                .eq("match_id", effective_match_id)
                .order("created_at", desc=True)
                .execute()
            )
        else:
            logs_res = await _db(
                lambda: db.table("game_action_logs")
                .select("*")
                .eq("game_id", game_id)
                .order("created_at", desc=True)
                .execute()
            )

        logs_list = logs_res.data or []
        last_action = logs_list[0] if logs_list else None

        active_subs = (
            ACTIVE_MATCH_SUBSTITUTIONS.get(str(effective_match_id), [])
            if effective_match_id
            else []
        )

        is_editing_closed = bool(game_row.get("is_editing_closed", False))
        game_status = game_row.get("status")

        return {
            "game": {
                "id": game_row.get("id"),
                "chat_id": chat_id,
                "status": game_status,
                "is_editing_closed": is_editing_closed,
            },
            "status": game_status,
            "is_editing_closed": is_editing_closed,
            "teams": teams_res.data or [],
            "lineups": lineups_res.data or [],
            "matches": matches_list,
            "live_matches": live_matches,
            "active_match_id": effective_match_id,
            "actions": actions_res.data or [],
            "logs": logs_list,
            "last_action": last_action,
            "active_substitutions": active_subs,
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


@router.post("/logs")
async def create_action_log(
    payload: ActionLogSchema,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    await _require_game_stats_access(payload.game_id, user)
    db = get_db()
    user_id = user.get("id")
    logger.info("POST /api/match/logs payload=%s user_id=%s", payload.model_dump(), user_id)

    game = await _ensure_game_writable(db, payload.game_id, user_id, allow_closed_edit=allow_closed_edit)
    chat_id = _game_chat_id(game)

    try:
        extra = payload.payload or {}
        resolved_match_id = payload.match_id or await _resolve_default_live_match_id(db, payload.game_id)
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
            "match_id": resolved_match_id,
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
    match_id: str | None = Query(default=None),
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    await _require_game_stats_access(game_id, user)
    db = get_db()
    user_id = user.get("id")
    await _ensure_game_writable(db, game_id, user_id, allow_closed_edit=allow_closed_edit)

    try:
        if match_id:
            logs_res = await _db(
                lambda: db.table("game_action_logs")
                .select("*")
                .eq("game_id", game_id)
                .eq("match_id", match_id)
                .order("created_at", desc=True)
                .limit(1)
                .execute()
            )
        else:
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

        details = last_log.get("details") or {}
        target_match_id = last_log.get("match_id") or match_id

        if details.get("action_type") == "substitution" and target_match_id:
            subs = ACTIVE_MATCH_SUBSTITUTIONS.get(str(target_match_id))
            if subs:
                subs.pop()

        restored_match = None
        if target_match_id and (
            "prev_team_a_score" in details
            or "prev_team_b_score" in details
            or "team_a_delta" in details
            or "team_b_delta" in details
        ):
            m_res = await _db(
                lambda: db.table("game_matches").select("*").eq("id", target_match_id).execute()
            )
            if m_res.data:
                m_row = m_res.data[0]
                if "prev_team_a_score" in details or "prev_team_b_score" in details:
                    next_a = max(0, int(details.get("prev_team_a_score", m_row.get("team_a_score") or 0)))
                    next_b = max(0, int(details.get("prev_team_b_score", m_row.get("team_b_score") or 0)))
                else:
                    next_a = max(0, int(m_row.get("team_a_score") or 0) - int(details.get("team_a_delta") or 0))
                    next_b = max(0, int(m_row.get("team_b_score") or 0) - int(details.get("team_b_delta") or 0))

                upd = await _db(
                    lambda: db.table("game_matches")
                    .update({"team_a_score": next_a, "team_b_score": next_b})
                    .eq("id", target_match_id)
                    .execute()
                )
                if upd.data:
                    restored_match = upd.data[0]

        return {"success": True, "undone_action": last_log, "match": restored_match}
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
    clean_title = payload.title.strip()
    if not clean_title:
        raise HTTPException(status_code=422, detail="Action title must not be empty")

    await _require_chat_admin_access(payload.chat_id, user)

    db = get_db()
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
            if existing_chat_id is not None and int(existing_chat_id) != int(payload.chat_id):
                await _require_chat_admin_access(existing_chat_id, user)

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
    try:
        action_res = await _db(
            lambda: db.table("community_actions").select("*").eq("id", action_id).execute()
        )
        if not action_res.data:
            raise HTTPException(status_code=404, detail="Community action not found")

        action_obj = action_res.data[0]
        chat_id = action_obj.get("chat_id")

        await _require_chat_admin_access(chat_id, user)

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