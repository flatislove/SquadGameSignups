from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from backend.api.match_common import _check_chat_admin, _db, _ensure_game_writable, _game_chat_id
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
logger = logging.getLogger(__name__)


def _safe_float(val: Any, default: float = 1.0) -> float:
    if val is None or isinstance(val, bool):
        return float(default)
    try:
        return float(val)
    except (ValueError, TypeError):
        return float(default)


async def _resolve_chat_id(db: Any, group_id: str) -> int:
    raw = str(group_id or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Не указан идентификатор группы")

    try:
        return int(raw)
    except ValueError:
        pass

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
            if cid is not None and not isinstance(cid, bool):
                try:
                    return int(cid)
                except (ValueError, TypeError):
                    pass

    raise HTTPException(
        status_code=400,
        detail=f"Не удалось определить числовой chat_id для группы '{raw}'",
    )


async def _require_chat_admin_or_403(chat_id: int | None, user_id: int | None) -> None:
    if chat_id is None or not await _check_chat_admin(int(chat_id), user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")


def _serialize_action(row: dict[str, Any]) -> dict[str, Any]:
    pts = _safe_float(row.get("points"), default=1.0)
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
    weight_val = _safe_float(details.get("weight", default_points), default=default_points)

    title_val = (
        action_title
        or details.get("activity_title")
        or details.get("title")
        or row.get("action_type")
        or ""
    )
    return {
        **row,
        "activity_id": row.get("action_id"),
        "activity_title": title_val,
        "weight": weight_val,
        "notes": details.get("notes", ""),
    }


async def _build_day_summary(
    db: Any,
    game_id: str,
    match_id: str | None = None,
    chat_id: int | None = None,
) -> dict[str, Any]:
    q = db.table("game_action_logs").select("*").eq("game_id", str(game_id))
    if match_id:
        q = q.eq("match_id", str(match_id))

    if chat_id is not None:
        res, actions_res = await _db(
            lambda: (
                q.order("created_at", desc=True).execute(),
                db.table("community_actions").select("id, title, points").eq("chat_id", int(chat_id)).execute(),
            )
        )
        rows = res.data or []
        act_rows = actions_res.data or []
    else:
        res = await _db(lambda: q.order("created_at", desc=True).execute())
        rows = res.data or []
        actions_res = await _db(lambda: db.table("community_actions").select("id, title, points").execute())
        act_rows = actions_res.data or []

    actions_map: dict[str, dict[str, Any]] = {
        str(a.get("id")): a for a in act_rows if a.get("id") is not None
    }

    total_weight = 0.0
    by_player: dict[str, dict[str, Any]] = {}
    by_activity: dict[str, dict[str, Any]] = {}
    serialized: list[dict[str, Any]] = []

    for r in rows:
        act_id = str(r.get("action_id") or "")
        act_meta = actions_map.get(act_id) or {}
        def_pts = _safe_float(act_meta.get("points"), default=1.0)
        rec = _serialize_day_record(r, action_title=act_meta.get("title"), default_points=def_pts)
        serialized.append(rec)

        w = _safe_float(rec.get("weight"), default=0.0)
        total_weight = round(total_weight + w, 2)

        pid = str(rec.get("player_id") or "unknown")
        p_entry = by_player.setdefault(
            pid,
            {"player_id": pid, "count": 0, "total_weight": 0.0},
        )
        p_entry["count"] += 1
        p_entry["total_weight"] = round(p_entry["total_weight"] + w, 2)

        aid_key = act_id or rec.get("activity_title") or "other"
        a_entry = by_activity.setdefault(
            aid_key,
            {
                "activity_id": act_id or None,
                "title": rec.get("activity_title") or "Действие",
                "count": 0,
                "total_weight": 0.0,
            },
        )
        a_entry["count"] += 1
        a_entry["total_weight"] = round(a_entry["total_weight"] + w, 2)

    return {
        "records": serialized,
        "summary": {
            "total_records": len(serialized),
            "total_weight": total_weight,
            "by_player": list(by_player.values()),
            "by_activity": list(by_activity.values()),
        },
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
        raw_rows = res.data or []
        player_ids = [
            str(r.get("player_id"))
            for r in raw_rows
            if r.get("player_id") is not None and str(r.get("player_id")).strip()
        ]
        players_map: dict[str, dict[str, Any]] = {}
        if player_ids:
            p_res = await _db(
                lambda: db.table("players")
                .select("id, name, gender, mu, sigma")
                .in_("id", player_ids)
                .execute()
            )
            for pr in (p_res.data or []):
                if pr.get("id") is not None:
                    players_map[str(pr["id"])] = pr

        roster = []
        for row in raw_rows:
            pid = str(row.get("player_id") or row.get("user_id") or row.get("id") or "")
            if not pid:
                continue
            p_info = players_map.get(pid) or {}
            name = str(
                p_info.get("name")
                or row.get("player_name")
                or row.get("user_name")
                or row.get("name")
                or f"Игрок {pid}"
            )
            g_raw = str(row.get("gender") or p_info.get("gender") or "unknown").lower()
            gender = g_raw if g_raw in ("male", "female") else "unknown"
            raw_mu = row.get("mu") if row.get("mu") is not None else p_info.get("mu")
            raw_sigma = row.get("sigma") if row.get("sigma") is not None else p_info.get("sigma")
            mu = _safe_float(raw_mu, default=25.0)
            sigma = _safe_float(raw_sigma, default=8.333)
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
        team_names=payload.team_names or None,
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
    await _require_chat_admin_or_403(chat_id, user.get("id"))

    clean_title = payload.title.strip()
    if not clean_title:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Название активности не может быть пустым")

    raw_pts = getattr(payload, "points", None)
    points_val = _safe_float(raw_pts if raw_pts is not None else payload.default_weight, default=1.0)
    row = {
        "chat_id": chat_id,
        "title": clean_title,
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
    await _require_chat_admin_or_403(chat_id, user.get("id"))

    patch: dict[str, Any] = {}
    if payload.title is not None:
        clean_title = payload.title.strip()
        if not clean_title:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Название активности не может быть пустым")
        patch["title"] = clean_title

    pts = getattr(payload, "points", None)
    if pts is not None:
        patch["points"] = _safe_float(pts, default=1.0)
    elif payload.default_weight is not None:
        patch["points"] = _safe_float(payload.default_weight, default=1.0)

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


@router.get("/day-records")
async def list_day_records(
    game_id: str,
    match_id: str | None = None,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    data = await _build_day_summary(db, game_id=game_id, match_id=match_id)
    return {"success": True, **data}


@router.post("/day-records")
async def create_day_record(
    payload: DayActivityRecordCreate,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    act_res = await _db(
        lambda: db.table("community_actions").select("*").eq("id", payload.activity_id).execute()
    )
    if not act_res.data:
        raise HTTPException(status_code=404, detail="Вид активности не найден")

    act = act_res.data[0]
    default_pts = _safe_float(act.get("points"), default=1.0)
    weight_val = _safe_float(payload.weight, default=default_pts) if payload.weight is not None else default_pts

    game_chat: int | None = None
    if payload.game_id:
        game = await _ensure_game_writable(db, str(payload.game_id), user.get("id"), allow_closed_edit=allow_closed_edit)
        game_chat = _game_chat_id(game)

    chat_id = act.get("chat_id") if act.get("chat_id") is not None else game_chat
    if chat_id is None:
        await _require_chat_admin_or_403(None, user.get("id"))
        raise HTTPException(status_code=400, detail="Не удалось определить chat_id для записи активности")

    await _require_chat_admin_or_403(int(chat_id), user.get("id"))

    details: dict[str, Any] = {
        "weight": weight_val,
        "activity_title": act.get("title"),
    }
    if payload.notes is not None:
        details["notes"] = payload.notes

    row: dict[str, Any] = {
        "chat_id": int(chat_id),
        "game_id": payload.game_id,
        "match_id": payload.match_id,
        "player_id": payload.player_id,
        "action_id": payload.activity_id,
        "details": details,
    }
    res = await _db(lambda: db.table("game_action_logs").insert(row).execute())
    if not res.data:
        raise HTTPException(status_code=500, detail="Не удалось создать запись активности")

    summary_data = await _build_day_summary(db, game_id=payload.game_id, match_id=payload.match_id, chat_id=int(chat_id))
    return {
        "success": True,
        "record": _serialize_day_record(res.data[0], action_title=act.get("title"), default_points=default_pts),
        "summary": summary_data["summary"],
    }


@router.patch("/day-records/{record_id}")
async def update_day_record(
    record_id: str,
    payload: DayActivityRecordUpdate,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    existing = await _db(
        lambda: db.table("game_action_logs").select("*").eq("id", record_id).execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Запись активности не найдена")

    current = existing.data[0]
    game_id_str = str(current.get("game_id") or "")
    if game_id_str:
        game = await _ensure_game_writable(db, game_id_str, user.get("id"), allow_closed_edit=allow_closed_edit)
        target_chat = current.get("chat_id") if current.get("chat_id") is not None else _game_chat_id(game)
    else:
        target_chat = current.get("chat_id")

    await _require_chat_admin_or_403(int(target_chat) if target_chat is not None else None, user.get("id"))

    current_details = dict(current.get("details") or {}) if isinstance(current.get("details"), dict) else {}
    patch: dict[str, Any] = {}
    has_change = False
    resolved_title: str | None = None
    resolved_default_pts: float = 1.0

    if payload.player_id is not None:
        patch["player_id"] = payload.player_id
        has_change = True

    if payload.activity_id is not None:
        act_res = await _db(
            lambda: db.table("community_actions").select("*").eq("id", payload.activity_id).execute()
        )
        if not act_res.data:
            raise HTTPException(status_code=404, detail="Вид активности не найден")
        act = act_res.data[0]
        resolved_title = act.get("title")
        resolved_default_pts = _safe_float(act.get("points"), default=1.0)
        patch["action_id"] = payload.activity_id
        current_details["activity_title"] = resolved_title
        if payload.weight is None:
            current_details["weight"] = resolved_default_pts
        has_change = True

    if payload.weight is not None:
        current_details["weight"] = _safe_float(payload.weight, default=1.0)
        has_change = True

    if payload.notes is not None:
        current_details["notes"] = payload.notes
        has_change = True

    if not has_change:
        raise HTTPException(status_code=400, detail="Нет изменений")

    patch["details"] = current_details
    res = await _db(
        lambda: db.table("game_action_logs").update(patch).eq("id", record_id).execute()
    )
    saved = res.data[0] if res.data else {**current, **patch}
    match_id_str = str(saved.get("match_id") or current.get("match_id") or "") or None
    summary_data = await _build_day_summary(db, game_id=game_id_str, match_id=match_id_str) if game_id_str else {"summary": {}}

    return {
        "success": True,
        "record": _serialize_day_record(saved, action_title=resolved_title, default_points=resolved_default_pts),
        "summary": summary_data["summary"],
    }


@router.delete("/day-records/{record_id}")
async def delete_day_record(
    record_id: str,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    existing = await _db(
        lambda: db.table("game_action_logs").select("id, game_id, match_id, chat_id").eq("id", record_id).execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Запись активности не найдена")

    row = existing.data[0]
    game_id_str = str(row.get("game_id") or "")
    match_id_str = str(row.get("match_id") or "") or None
    if game_id_str:
        game = await _ensure_game_writable(db, game_id_str, user.get("id"), allow_closed_edit=allow_closed_edit)
        target_chat = row.get("chat_id") if row.get("chat_id") is not None else _game_chat_id(game)
    else:
        target_chat = row.get("chat_id")

    await _require_chat_admin_or_403(int(target_chat) if target_chat is not None else None, user.get("id"))

    await _db(lambda: db.table("game_action_logs").delete().eq("id", record_id).execute())
    summary_data = await _build_day_summary(db, game_id=game_id_str, match_id=match_id_str) if game_id_str else {"summary": {}}

    return {
        "success": True,
        "deleted_id": record_id,
        "summary": summary_data["summary"],
    }