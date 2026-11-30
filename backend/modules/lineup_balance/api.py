from __future__ import annotations

from typing import Any
from fastapi import APIRouter, Depends, HTTPException

from backend.api.match_common import _db
from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.modules.lineup_balance.contracts import (
    BalancerPlayerIn,
    DayActivityRecordCreate,
    DayActivityRecordUpdate,
    GroupActivityCreate,
    GroupActivityUpdate,
    LineupSplitRequest,
    LineupSplitResponse,
)
from backend.modules.lineup_balance.solver import build_balanced_variants

router = APIRouter(prefix="/api/lineup-balance", tags=["lineup-balance"])


async def _resolve_chat_id(db: Any, group_id: str) -> int:
    raw = str(group_id or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Не указан идентификатор группы")

    try:
        return int(raw)
    except ValueError:
        pass

    # Пробуем найти группу по строковому идентификатору/названию в таблице groups
    res = await _db(lambda: db.table("groups").select("*").limit(200).execute())
    for row in (res.data or []):
        candidates = [
            row.get("slug"),
            row.get("code"),
            row.get("username"),
            row.get("name"),
            row.get("title"),
        ]
        if any(isinstance(c, str) and c.strip() == raw for c in candidates):
            cid = row.get("chat_id") or row.get("id")
            if cid is not None:
                try:
                    return int(cid)
                except (ValueError, TypeError):
                    pass

    raise HTTPException(
        status_code=400,
        detail=f"Не удалось определить числовой chat_id для группы '{raw}'",
    )


def _serialize_action(row: dict[str, Any]) -> dict[str, Any]:
    pts = float(row.get("points") if row.get("points") is not None else 1.0)
    return {
        **row,
        "group_id": str(row.get("chat_id", "")),
        "points": pts,
        "default_weight": pts,
        "is_active": True,
    }


def _serialize_day_record(
    row: dict[str, Any],
    action_title: str | None = None,
    default_points: float = 1.0,
) -> dict[str, Any]:
    details = row.get("details") if isinstance(row.get("details"), dict) else {}
    raw_weight = details.get("weight", default_points)
    try:
        weight_val = float(raw_weight)
    except (ValueError, TypeError):
        weight_val = float(default_points)

    title_val = action_title or details.get("activity_title") or details.get("title") or ""
    return {
        **row,
        "activity_id": row.get("action_id"),
        "activity_title": title_val,
        "weight": weight_val,
    }


@router.post("/split", response_model=LineupSplitResponse)
async def split_lineups(
    payload: LineupSplitRequest,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    roster = payload.players

    if not roster:
        res = await _db(
            lambda: db.table("game_signups").select("*").eq("game_id", payload.game_id).execute()
        )
        roster = []
        for row in (res.data or []):
            pid = str(row.get("player_id") or row.get("user_id") or row.get("id") or "")
            if not pid:
                continue
            name = str(row.get("player_name") or row.get("user_name") or row.get("name") or f"Игрок {pid}")
            g_raw = str(row.get("gender") or "unknown").lower()
            gender = g_raw if g_raw in ("male", "female") else "unknown"
            mu = float(row.get("mu") if row.get("mu") is not None else 25.0)
            sigma = float(row.get("sigma") if row.get("sigma") is not None else 8.333)
            roster.append(BalancerPlayerIn(player_id=pid, name=name, gender=gender, mu=mu, sigma=sigma))

    if not roster:
        raise HTTPException(status_code=400, detail="Нет игроков для деления составов")

    variants = build_balanced_variants(
        players=roster,
        teams_count=payload.teams_count,
        team_size=payload.team_size,
        balanced_gender=payload.balanced_gender,
        together_groups=payload.together_groups,
        apart_pairs=payload.apart_pairs,
        variants_count=payload.variants_count,
    )
    return LineupSplitResponse(success=True, variants=variants)


@router.get("/groups/{group_id}/activities")
async def get_group_activities(group_id: str, user: dict = Depends(get_current_user)):
    db = get_db()
    chat_id = await _resolve_chat_id(db, group_id)
    res = await _db(
        lambda: db.table("community_actions")
        .select("*")
        .eq("chat_id", chat_id)
        .order("created_at")
        .execute()
    )
    items = [_serialize_action(r) for r in (res.data or [])]
    return {"success": True, "activities": items}


@router.post("/groups/{group_id}/activities")
async def add_group_activity(
    group_id: str,
    payload: GroupActivityCreate,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    chat_id = await _resolve_chat_id(db, group_id)
    points_val = float(
        getattr(payload, "points", None)
        if getattr(payload, "points", None) is not None
        else payload.default_weight
    )
    row = {
        "chat_id": chat_id,
        "title": payload.title.strip(),
        "points": points_val,
    }
    res = await _db(lambda: db.table("community_actions").insert(row).execute())
    if not res.data:
        raise HTTPException(status_code=500, detail="Не удалось добавить активность в справочник")
    return {"success": True, "activity": _serialize_action(res.data[0])}


@router.patch("/groups/{group_id}/activities/{activity_id}")
async def patch_group_activity(
    group_id: str,
    activity_id: str,
    payload: GroupActivityUpdate,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    chat_id = await _resolve_chat_id(db, group_id)
    patch: dict[str, Any] = {}
    if payload.title is not None:
        patch["title"] = payload.title.strip()

    pts = getattr(payload, "points", None)
    if pts is not None:
        patch["points"] = float(pts)
    elif payload.default_weight is not None:
        patch["points"] = float(payload.default_weight)

    if not patch:
        raise HTTPException(status_code=400, detail="Нет данных для обновления")

    res = await _db(
        lambda: db.table("community_actions")
        .update(patch)
        .eq("id", activity_id)
        .eq("chat_id", chat_id)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=404, detail="Активность в справочнике группы не найдена")
    return {"success": True, "activity": _serialize_action(res.data[0])}


@router.post("/day-records")
async def create_day_record(
    payload: DayActivityRecordCreate,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    act_res = await _db(
        lambda: db.table("community_actions").select("*").eq("id", payload.activity_id).execute()
    )
    if not act_res.data:
        raise HTTPException(status_code=404, detail="Вид активности не найден")

    act = act_res.data[0]
    default_pts = float(act.get("points") if act.get("points") is not None else 1.0)
    weight_val = float(payload.weight) if payload.weight is not None else default_pts

    chat_id = act.get("chat_id")
    if chat_id is None and payload.game_id:
        game_res = await _db(
            lambda: db.table("games").select("chat_id").eq("id", payload.game_id).limit(1).execute()
        )
        if game_res.data:
            chat_id = game_res.data[0].get("chat_id")

    if chat_id is None:
        raise HTTPException(status_code=400, detail="Не удалось определить chat_id для записи активности")

    row: dict[str, Any] = {
        "chat_id": int(chat_id),
        "game_id": payload.game_id,
        "match_id": payload.match_id,
        "player_id": payload.player_id,
        "action_id": payload.activity_id,
        "details": {
            "weight": weight_val,
            "activity_title": act.get("title"),
        },
    }
    res = await _db(lambda: db.table("game_action_logs").insert(row).execute())
    if not res.data:
        raise HTTPException(status_code=500, detail="Не удалось создать запись активности")
    return {
        "success": True,
        "record": _serialize_day_record(res.data[0], action_title=act.get("title"), default_points=default_pts),
    }


@router.patch("/day-records/{record_id}")
async def update_day_record(
    record_id: str,
    payload: DayActivityRecordUpdate,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    existing = await _db(
        lambda: db.table("game_action_logs").select("*").eq("id", record_id).execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Запись активности не найдена")

    current = existing.data[0]
    current_details = dict(current.get("details") or {}) if isinstance(current.get("details"), dict) else {}
    patch: dict[str, Any] = {}

    if payload.activity_id is not None:
        act_res = await _db(
            lambda: db.table("community_actions").select("*").eq("id", payload.activity_id).execute()
        )
        if not act_res.data:
            raise HTTPException(status_code=404, detail="Вид активности не найден")
        act = act_res.data[0]
        default_pts = float(act.get("points") if act.get("points") is not None else 1.0)
        patch["action_id"] = payload.activity_id
        current_details["activity_title"] = act.get("title")
        if payload.weight is None:
            current_details["weight"] = default_pts

    if payload.weight is not None:
        current_details["weight"] = float(payload.weight)

    if payload.activity_id is None and payload.weight is None:
        raise HTTPException(status_code=400, detail="Нет изменений")

    patch["details"] = current_details
    res = await _db(
        lambda: db.table("game_action_logs").update(patch).eq("id", record_id).execute()
    )
    saved = res.data[0] if res.data else {**current, **patch}
    return {"success": True, "record": _serialize_day_record(saved)}


@router.delete("/day-records/{record_id}")
async def delete_day_record(
    record_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    await _db(lambda: db.table("game_action_logs").delete().eq("id", record_id).execute())
    return {"success": True, "deleted_id": record_id}