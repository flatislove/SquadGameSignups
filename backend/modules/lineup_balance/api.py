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
    res = await _db(
        lambda: db.table("group_activities")
        .select("*")
        .eq("group_id", group_id)
        .order("sort_order")
        .execute()
    )
    return {"success": True, "activities": res.data or []}


@router.post("/groups/{group_id}/activities")
async def add_group_activity(
    group_id: str,
    payload: GroupActivityCreate,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    row = {
        "group_id": group_id,
        "title": payload.title.strip(),
        "default_weight": float(payload.default_weight),
        "sort_order": int(payload.sort_order),
        "is_active": True,
    }
    res = await _db(lambda: db.table("group_activities").insert(row).execute())
    if not res.data:
        raise HTTPException(status_code=500, detail="Не удалось добавить активность в справочник")
    return {"success": True, "activity": res.data[0]}


@router.patch("/groups/{group_id}/activities/{activity_id}")
async def patch_group_activity(
    group_id: str,
    activity_id: str,
    payload: GroupActivityUpdate,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    patch: dict[str, Any] = {}
    if payload.title is not None:
        patch["title"] = payload.title.strip()
    if payload.default_weight is not None:
        patch["default_weight"] = float(payload.default_weight)
    if payload.sort_order is not None:
        patch["sort_order"] = int(payload.sort_order)
    if payload.is_active is not None:
        patch["is_active"] = bool(payload.is_active)

    if not patch:
        raise HTTPException(status_code=400, detail="Нет данных для обновления")

    res = await _db(
        lambda: db.table("group_activities")
        .update(patch)
        .eq("id", activity_id)
        .eq("group_id", group_id)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=404, detail="Активность в справочнике группы не найдена")
    return {"success": True, "activity": res.data[0]}


@router.post("/day-records")
async def create_day_record(
    payload: DayActivityRecordCreate,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    act_res = await _db(
        lambda: db.table("group_activities").select("*").eq("id", payload.activity_id).execute()
    )
    if not act_res.data:
        raise HTTPException(status_code=404, detail="Вид активности не найден")

    act = act_res.data[0]
    weight_val = (
        float(payload.weight)
        if payload.weight is not None
        else float(act.get("default_weight", 1.0))
    )

    row: dict[str, Any] = {
        "game_id": payload.game_id,
        "match_id": payload.match_id,
        "player_id": payload.player_id,
        "activity_id": payload.activity_id,
        "activity_title": act.get("title"),
        "weight": weight_val,
    }
    res = await _db(lambda: db.table("day_player_activities").insert(row).execute())
    if not res.data:
        raise HTTPException(status_code=500, detail="Не удалось создать запись активности")
    return {"success": True, "record": res.data[0]}


@router.patch("/day-records/{record_id}")
async def update_day_record(
    record_id: str,
    payload: DayActivityRecordUpdate,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    existing = await _db(
        lambda: db.table("day_player_activities").select("*").eq("id", record_id).execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Запись активности не найдена")

    patch: dict[str, Any] = {}
    if payload.activity_id is not None:
        act_res = await _db(
            lambda: db.table("group_activities").select("*").eq("id", payload.activity_id).execute()
        )
        if not act_res.data:
            raise HTTPException(status_code=404, detail="Вид активности не найден")
        act = act_res.data[0]
        patch["activity_id"] = payload.activity_id
        patch["activity_title"] = act.get("title")
        if payload.weight is None:
            patch["weight"] = float(act.get("default_weight", 1.0))

    if payload.weight is not None:
        patch["weight"] = float(payload.weight)

    if not patch:
        raise HTTPException(status_code=400, detail="Нет изменений")

    res = await _db(
        lambda: db.table("day_player_activities").update(patch).eq("id", record_id).execute()
    )
    return {"success": True, "record": res.data[0] if res.data else {**existing.data[0], **patch}}


@router.delete("/day-records/{record_id}")
async def delete_day_record(
    record_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    await _db(lambda: db.table("day_player_activities").delete().eq("id", record_id).execute())
    return {"success": True, "deleted_id": record_id}