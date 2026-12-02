from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from backend.modules.gameplay.common import DEFAULT_ACTION_POINTS, _check_chat_admin, _db, _game_chat_id
from backend.modules.gameplay.rating import (
    DEFAULT_MU,
    DEFAULT_SIGMA,
    _extract_match_substitutions,
    recalculate_match_rating,
)
from backend.core.auth import get_current_user
from backend.core.db import get_db

router = APIRouter(prefix="/api/games", tags=["game-day-lifecycle"])
logger = logging.getLogger(__name__)


class ClosedDayFinishEditSchema(BaseModel):
    recalculate_subsequent_days: bool = True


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


async def _release_bound_scoreboards(db, game_id: str) -> None:
    try:
        await _db(
            lambda: db.table("scoreboards")
            .update({"active_game_id": None})
            .eq("active_game_id", str(game_id))
            .execute()
        )
    except Exception as exc:
        logger.warning("Failed to release bound scoreboards for game %s: %s", game_id, exc)


async def _collect_day_player_ids(
    lineups: list[dict[str, Any]],
    matches: list[dict[str, Any]],
    logs: list[dict[str, Any]],
) -> list[str]:
    ids: set[str] = set()
    for row in lineups:
        if row.get("player_id") is not None:
            ids.add(str(row["player_id"]))
    for m in matches:
        for sub in _extract_match_substitutions(m):
            if sub.get("starter_player_id"):
                ids.add(str(sub["starter_player_id"]))
            if sub.get("substitute_player_id"):
                ids.add(str(sub["substitute_player_id"]))
    for lg in logs:
        if lg.get("player_id") is not None:
            ids.add(str(lg["player_id"]))
        details = lg.get("details") if isinstance(lg.get("details"), dict) else {}
        if details.get("player_id") is not None:
            ids.add(str(details["player_id"]))
    return sorted(ids)


async def _save_day_snapshot(
    db,
    game_id: str,
    chat_id: int | None,
    player_ids: list[str],
) -> None:
    players_by_id: dict[str, dict[str, Any]] = {}
    if player_ids:
        p_res = await _db(
            lambda: db.table("players")
            .select("id, mu, sigma, games_played, wins")
            .in_("id", player_ids)
            .execute()
        )
        for p in (p_res.data or []):
            if p.get("id") is not None:
                players_by_id[str(p["id"])] = p

    ratings_by_pid: dict[str, dict[str, Any]] = {}
    if chat_id is not None and player_ids:
        r_res = await _db(
            lambda: db.table("player_ratings")
            .select("*")
            .eq("chat_id", chat_id)
            .in_("player_id", player_ids)
            .execute()
        )
        for r in (r_res.data or []):
            if r.get("player_id") is not None:
                ratings_by_pid[str(r["player_id"])] = r

    snapshot_rows = [
        {
            "game_id": game_id,
            "chat_id": chat_id,
            "player_id": pid,
            "mu": float((players_by_id.get(pid) or {}).get("mu") if (players_by_id.get(pid) or {}).get("mu") is not None else DEFAULT_MU),
            "sigma": float((players_by_id.get(pid) or {}).get("sigma") if (players_by_id.get(pid) or {}).get("sigma") is not None else DEFAULT_SIGMA),
            "games_played": int((players_by_id.get(pid) or {}).get("games_played") or 0),
            "wins": int((players_by_id.get(pid) or {}).get("wins") or 0),
            "player_rating_row": ratings_by_pid.get(pid) or {},
        }
        for pid in player_ids
    ]

    await _db(lambda: db.table("game_day_rating_snapshots").delete().eq("game_id", game_id).execute())
    if snapshot_rows:
        await _db(lambda: db.table("game_day_rating_snapshots").insert(snapshot_rows).execute())


async def _restore_day_snapshot(db, game_id: str, chat_id: int | None) -> None:
    snap_res = await _db(
        lambda: db.table("game_day_rating_snapshots")
        .select("*")
        .eq("game_id", game_id)
        .execute()
    )
    for row in (snap_res.data or []):
        pid = str(row.get("player_id") or "").strip()
        if not pid:
            continue
        mu_val = float(row.get("mu") if row.get("mu") is not None else DEFAULT_MU)
        sigma_val = float(row.get("sigma") if row.get("sigma") is not None else DEFAULT_SIGMA)
        gp_val = int(row.get("games_played") or 0)
        wins_val = int(row.get("wins") or 0)

        await _db(
            lambda pid=pid, mu_val=mu_val, sigma_val=sigma_val, gp_val=gp_val, wins_val=wins_val:
            db.table("players")
            .update({
                "mu": mu_val,
                "sigma": sigma_val,
                "games_played": gp_val,
                "wins": wins_val,
            })
            .eq("id", pid)
            .execute()
        )

        prev_rating = row.get("player_rating_row")
        if chat_id is not None and isinstance(prev_rating, dict) and prev_rating:
            restore_doc = {k: v for k, v in prev_rating.items() if k != "id"}
            await _db(
                lambda restore_doc=restore_doc: db.table("player_ratings")
                .upsert(restore_doc, on_conflict="chat_id,player_id")
                .execute()
            )


async def _run_batch_trueskill_for_day(db, game: dict[str, Any], force: bool = True) -> dict[str, Any]:
    game_id = str(game["id"])
    chat_id = _game_chat_id(game)

    matches_res, lineups_res, logs_res, actions_res = await asyncio.gather(
        _db(lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()),
        _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute()),
        _db(lambda: db.table("game_action_logs").select("*").eq("game_id", game_id).execute()),
        _db(
            lambda: db.table("community_actions").select("id, points").eq("chat_id", chat_id).execute()
            if chat_id is not None
            else type("obj", (), {"data": []})()
        ),
    )

    finished_matches = [
        m for m in (matches_res.data or [])
        if str(m.get("match_status") or "").strip().lower() == "finished"
    ]
    lineups = lineups_res.data or []
    all_logs = logs_res.data or []
    actions_by_id = {
        str(a["id"]): float(a.get("points") if a.get("points") is not None else DEFAULT_ACTION_POINTS)
        for a in (actions_res.data or [])
        if a.get("id") is not None
    }

    player_ids = await _collect_day_player_ids(lineups, finished_matches, all_logs)
    await _save_day_snapshot(db, game_id, chat_id, player_ids)

    players_by_id: dict[str, dict[str, Any]] = {}
    if player_ids:
        p_res = await _db(
            lambda: db.table("players")
            .select("id, mu, sigma, games_played, wins")
            .in_("id", player_ids)
            .execute()
        )
        for p in (p_res.data or []):
            if p.get("id") is not None:
                players_by_id[str(p["id"])] = p

    for m in finished_matches:
        await _db(
            lambda mid=str(m["id"]): db.table("game_matches")
            .update({"rating_recalculated": False})
            .eq("id", mid)
            .execute()
        )
        m["rating_recalculated"] = False

    match_results: list[dict[str, Any]] = []
    for match_obj in finished_matches:
        mid = str(match_obj["id"])
        m_logs = [lg for lg in all_logs if str(lg.get("match_id") or "") == mid]
        res = await recalculate_match_rating(
            db=db,
            match_obj=match_obj,
            lineups=lineups,
            match_logs=m_logs,
            actions_by_id=actions_by_id,
            players_by_id=players_by_id,
            chat_id=chat_id,
            force=force,
        )
        match_results.append(res)

    return {
        "game_id": game_id,
        "finished_matches_count": len(finished_matches),
        "players_snapshotted": len(player_ids),
        "match_results": match_results,
    }


@router.post("/{game_id}/close")
async def close_game_day(
    game_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    g_res = await _db(lambda: db.table("games").select("*").eq("id", game_id).execute())
    if not g_res.data:
        raise HTTPException(status_code=404, detail="Игра не найдена")
    game = g_res.data[0]

    if not await _check_chat_admin(_game_chat_id(game), user.get("id")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    if str(game.get("status") or "").strip().lower() == "cancelled":
        raise HTTPException(status_code=409, detail="Отменённую игру нельзя закрыть")

    matches_res = await _db(
        lambda: db.table("game_matches")
        .select("id, match_order, set_number, match_status")
        .eq("game_id", game_id)
        .order("match_order")
        .execute()
    )
    unfinished = [
        {
            "id": m.get("id"),
            "match_order": m.get("match_order"),
            "set_number": m.get("set_number"),
            "match_status": m.get("match_status"),
        }
        for m in (matches_res.data or [])
        if str(m.get("match_status") or "").strip().lower() != "finished"
    ]
    if unfinished:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": "Нельзя закрыть игровой день: есть незавершённые матчи",
                "unfinished_matches": unfinished,
            },
        )

    batch_summary = await _run_batch_trueskill_for_day(db, game, force=True)
    now_iso = datetime.now(timezone.utc).isoformat()
    update_payload: dict[str, Any] = {
        "status": "closed",
        "closed_at": now_iso,
        "is_editing_closed": False,
    }
    if user.get("id") is not None:
        try:
            update_payload["closed_by"] = int(user["id"])
        except (TypeError, ValueError):
            pass

    await _db(
        lambda update_payload=update_payload: db.table("games")
        .update(update_payload)
        .eq("id", game_id)
        .execute()
    )
    await _release_bound_scoreboards(db, game_id)

    return {
        "success": True,
        "game_id": game_id,
        "status": "closed",
        "closed_at": now_iso,
        "trueskill": batch_summary,
    }


@router.post("/{game_id}/unlock-closed-edit")
async def unlock_closed_day_edit(
    game_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    g_res = await _db(lambda: db.table("games").select("*").eq("id", game_id).execute())
    if not g_res.data:
        raise HTTPException(status_code=404, detail="Игра не найдена")
    game = g_res.data[0]

    if not await _check_chat_admin(_game_chat_id(game), user.get("id")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    if str(game.get("status") or "").strip().lower() != "closed":
        raise HTTPException(status_code=409, detail="Разблокировать можно только закрытый игровой день")

    await _db(
        lambda: db.table("games")
        .update({"is_editing_closed": True})
        .eq("id", game_id)
        .execute()
    )
    return {
        "success": True,
        "game_id": game_id,
        "allow_closed_edit": True,
        "is_editing_closed": True,
    }


@router.post("/{game_id}/finish-closed-edit")
async def finish_closed_day_edit(
    game_id: str,
    payload: ClosedDayFinishEditSchema | None = None,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    g_res = await _db(lambda: db.table("games").select("*").eq("id", game_id).execute())
    if not g_res.data:
        raise HTTPException(status_code=404, detail="Игра не найдена")
    game = g_res.data[0]
    chat_id = _game_chat_id(game)

    if not await _check_chat_admin(chat_id, user.get("id")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")

    matches_res = await _db(
        lambda: db.table("game_matches")
        .select("id, match_order, match_status")
        .eq("game_id", game_id)
        .execute()
    )
    unfinished = [
        m for m in (matches_res.data or [])
        if str(m.get("match_status") or "").strip().lower() != "finished"
    ]
    if unfinished:
        raise HTTPException(
            status_code=409,
            detail="Завершить правку закрытого дня нельзя, пока есть матчи со статусом не finished",
        )

    await _restore_day_snapshot(db, game_id, chat_id)
    recalc_summary = await _run_batch_trueskill_for_day(db, game, force=True)

    recalculated_later_days: list[str] = []
    if (payload.recalculate_subsequent_days if payload else True) and chat_id is not None:
        base_closed_dt = _parse_iso_dt(game.get("closed_at"))
        later_res = await _db(
            lambda: db.table("games")
            .select("*")
            .eq("chat_id", chat_id)
            .eq("status", "closed")
            .neq("id", game_id)
            .order("closed_at")
            .execute()
        )
        for later_game in (later_res.data or []):
            later_closed_dt = _parse_iso_dt(later_game.get("closed_at"))
            if base_closed_dt and later_closed_dt and later_closed_dt <= base_closed_dt:
                continue
            await _run_batch_trueskill_for_day(db, later_game, force=True)
            recalculated_later_days.append(str(later_game["id"]))

    await _db(
        lambda: db.table("games")
        .update({"status": "closed", "is_editing_closed": False})
        .eq("id", game_id)
        .execute()
    )

    return {
        "success": True,
        "game_id": game_id,
        "status": "closed",
        "is_editing_closed": False,
        "trueskill": recalc_summary,
        "recalculated_subsequent_days": recalculated_later_days,
    }

