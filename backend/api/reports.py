from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from backend.api.match_common import DEFAULT_ACTION_POINTS, _db
from backend.core.auth import get_current_user
from backend.core.db import get_db

router = APIRouter(prefix="/api/reports", tags=["reports"])


def _period_cutoff(period: str) -> datetime | None:
    now = datetime.now(timezone.utc)
    p = (period or "all").strip().lower()
    if p == "month":
        return now - timedelta(days=30)
    if p == "half_year":
        return now - timedelta(days=182)
    return None


def _parse_iso_dt(val: Any) -> datetime | None:
    if not val:
        return None
    if isinstance(val, datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    try:
        dt = datetime.fromisoformat(str(val).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


@router.get("/day/{game_id}/teams")
async def get_day_teams_report(
    game_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    g_res = await _db(lambda: db.table("games").select("*").eq("id", game_id).execute())
    if not g_res.data:
        raise HTTPException(status_code=404, detail="Игра не найдена")
    game = g_res.data[0]
    chat_id = game.get("chat_id")

    teams_res, lineups_res, matches_res, logs_res, actions_res = await asyncio.gather(
        _db(lambda: db.table("game_teams").select("*").eq("game_id", game_id).order("created_at").execute()),
        _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute()),
        _db(lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()),
        _db(lambda: db.table("game_action_logs").select("*").eq("game_id", game_id).execute()),
        _db(
            lambda: db.table("community_actions").select("id, title, points").eq("chat_id", chat_id).execute()
            if chat_id is not None
            else type("obj", (), {"data": []})()
        ),
    )

    teams = teams_res.data or []
    lineups = lineups_res.data or []
    finished_matches = [
        m for m in (matches_res.data or [])
        if str(m.get("match_status") or "").strip().lower() == "finished"
    ]
    logs = logs_res.data or []
    actions_map = {
        str(a["id"]): {
            "title": a.get("title") or "Действие",
            "points": float(a.get("points") if a.get("points") is not None else DEFAULT_ACTION_POINTS),
        }
        for a in (actions_res.data or [])
        if a.get("id") is not None
    }

    player_ids = sorted({
        str(row["player_id"]) for row in lineups if row.get("player_id") is not None
    } | {
        str(lg["player_id"]) for lg in logs if lg.get("player_id") is not None
    })

    players_name_map: dict[str, str] = {}
    if player_ids:
        p_res = await _db(
            lambda: db.table("players").select("id, name, telegram_id").in_("id", player_ids).execute()
        )
        for p in (p_res.data or []):
            pid = str(p["id"])
            players_name_map[pid] = p.get("name") or f"Игрок #{p.get('telegram_id') or pid[:6]}"

    stats_by_team: dict[str, dict[str, Any]] = {}
    seen_players_by_team: dict[str, set[str]] = {}
    for t in teams:
        tid = str(t["id"])
        stats_by_team[tid] = {
            "team_id": tid,
            "name": t.get("name") or "Команда",
            "points": 0,
            "played": 0,
            "wins": 0,
            "draws": 0,
            "losses": 0,
            "goals_for": 0,
            "goals_against": 0,
            "goal_diff": 0,
            "players": [],
            "activities_count": 0,
            "activities_weight": 0.0,
        }
        seen_players_by_team[tid] = set()

    for m in finished_matches:
        ta = str(m.get("team_a_id") or "")
        tb = str(m.get("team_b_id") or "")
        sa = int(m.get("team_a_score") or 0)
        sb = int(m.get("team_b_score") or 0)
        if ta not in stats_by_team or tb not in stats_by_team:
            continue

        stats_by_team[ta]["played"] += 1
        stats_by_team[tb]["played"] += 1
        stats_by_team[ta]["goals_for"] += sa
        stats_by_team[ta]["goals_against"] += sb
        stats_by_team[tb]["goals_for"] += sb
        stats_by_team[tb]["goals_against"] += sa

        if sa > sb:
            stats_by_team[ta]["points"] += 3
            stats_by_team[ta]["wins"] += 1
            stats_by_team[tb]["losses"] += 1
        elif sb > sa:
            stats_by_team[tb]["points"] += 3
            stats_by_team[tb]["wins"] += 1
            stats_by_team[ta]["losses"] += 1
        else:
            stats_by_team[ta]["points"] += 1
            stats_by_team[tb]["points"] += 1
            stats_by_team[ta]["draws"] += 1
            stats_by_team[tb]["draws"] += 1

    player_to_team: dict[str, str] = {}
    for row in lineups:
        pid = str(row.get("player_id") or "")
        tid = str(row.get("team_id") or "")
        if pid and tid in stats_by_team:
            player_to_team[pid] = tid
            if pid not in seen_players_by_team[tid]:
                seen_players_by_team[tid].add(pid)
                stats_by_team[tid]["players"].append({
                    "player_id": pid,
                    "name": players_name_map.get(pid, pid),
                })

    for lg in logs:
        details = lg.get("details") if isinstance(lg.get("details"), dict) else {}
        if details.get("action_type") == "substitution":
            continue
        pid = str(lg.get("player_id") or details.get("player_id") or "")
        tid = player_to_team.get(pid)
        if tid and tid in stats_by_team:
            act_meta = actions_map.get(str(lg.get("action_id") or ""), {"points": DEFAULT_ACTION_POINTS})
            stats_by_team[tid]["activities_count"] += 1
            stats_by_team[tid]["activities_weight"] = round(
                stats_by_team[tid]["activities_weight"] + float(act_meta["points"]), 2
            )

    standings = list(stats_by_team.values())
    for row in standings:
        row["goal_diff"] = row["goals_for"] - row["goals_against"]

    standings.sort(
        key=lambda r: (
            -r["points"],
            -r["goal_diff"],
            -r["goals_for"],
            r["name"].lower(),
        )
    )

    return {
        "success": True,
        "game_id": game_id,
        "status": game.get("status"),
        "standings": standings,
    }


@router.get("/player")
async def get_player_report(
    player_id: str = Query(...),
    period: str = Query(default="all"),
    game_id: str | None = Query(default=None),
    user: dict = Depends(get_current_user),
):
    db = get_db()
    pid_str = str(player_id)
    period_norm = (period or "all").strip().lower()
    if period_norm not in ("day", "month", "half_year", "all"):
        raise HTTPException(status_code=422, detail="Некорректный период отчёта")

    lineups_res, logs_res = await asyncio.gather(
        _db(lambda: db.table("game_lineups").select("*").eq("player_id", pid_str).execute()),
        _db(lambda: db.table("game_action_logs").select("*").eq("player_id", pid_str).execute()),
    )

    lineups = lineups_res.data or []
    logs = [
        lg for lg in (logs_res.data or [])
        if not (isinstance(lg.get("details"), dict) and lg["details"].get("action_type") == "substitution")
    ]

    candidate_game_ids = sorted({
        str(row["game_id"]) for row in lineups if row.get("game_id")
    } | {
        str(lg["game_id"]) for lg in logs if lg.get("game_id")
    })

    if not candidate_game_ids:
        return {
            "success": True,
            "player_id": pid_str,
            "period": period_norm,
            "games_count": 0,
            "total_activities": 0,
            "avg_activities_per_game": 0.0,
            "winrate": 0.0,
            "last_visited_at": None,
        }

    games_res = await _db(
        lambda: db.table("games").select("id, date, created_at, status").in_("id", candidate_game_ids).execute()
    )
    games_map = {str(g["id"]): g for g in (games_res.data or [])}

    if period_norm == "day":
        if game_id:
            target_ids = [str(game_id)] if str(game_id) in games_map else []
        else:
            latest_gid: str | None = None
            latest_dt: datetime | None = None
            for gid in candidate_game_ids:
                g = games_map.get(gid)
                if not g:
                    continue
                g_dt = _parse_iso_dt(g.get("date")) or _parse_iso_dt(g.get("created_at"))
                if latest_dt is None or (g_dt and g_dt > latest_dt):
                    latest_dt = g_dt
                    latest_gid = gid
            target_ids = [latest_gid] if latest_gid else candidate_game_ids[:1]

        filtered_game_ids = set(target_ids)
        last_visit_dt = (
            _parse_iso_dt(games_map[target_ids[0]].get("date"))
            or _parse_iso_dt(games_map[target_ids[0]].get("created_at"))
        ) if target_ids else None
    else:
        cutoff = _period_cutoff(period_norm)
        filtered_game_ids = set()
        last_visit_dt = None

        for gid in candidate_game_ids:
            g = games_map.get(gid)
            if not g:
                continue
            g_dt = _parse_iso_dt(g.get("date")) or _parse_iso_dt(g.get("created_at"))
            if cutoff and g_dt and g_dt < cutoff:
                continue
            filtered_game_ids.add(gid)
            if g_dt and (last_visit_dt is None or g_dt > last_visit_dt):
                last_visit_dt = g_dt

    filtered_logs = [lg for lg in logs if str(lg.get("game_id") or "") in filtered_game_ids]
    total_activities = len(filtered_logs)
    games_count = len(filtered_game_ids)
    avg_per_game = round(total_activities / games_count, 2) if games_count > 0 else 0.0

    team_by_game = {
        str(row["game_id"]): str(row["team_id"])
        for row in lineups
        if str(row.get("game_id") or "") in filtered_game_ids and row.get("team_id")
    }
    wins_count = 0
    decided_count = 0

    if team_by_game:
        matches_res = await _db(
            lambda: db.table("game_matches")
            .select("game_id, team_a_id, team_b_id, team_a_score, team_b_score, match_status")
            .in_("game_id", list(team_by_game.keys()))
            .eq("match_status", "finished")
            .execute()
        )
        for m in (matches_res.data or []):
            gid = str(m.get("game_id") or "")
            ptid = team_by_game.get(gid)
            if not ptid:
                continue
            ta = str(m.get("team_a_id") or "")
            tb = str(m.get("team_b_id") or "")
            if ptid not in (ta, tb):
                continue
            sa = int(m.get("team_a_score") or 0)
            sb = int(m.get("team_b_score") or 0)
            if sa == sb:
                continue
            decided_count += 1
            if (ptid == ta and sa > sb) or (ptid == tb and sb > sa):
                wins_count += 1

    winrate = round((wins_count / decided_count) * 100.0, 1) if decided_count > 0 else 0.0

    return {
        "success": True,
        "player_id": pid_str,
        "period": period_norm,
        "games_count": games_count,
        "total_activities": total_activities,
        "avg_activities_per_game": avg_per_game,
        "winrate": winrate,
        "last_visited_at": last_visit_dt.isoformat() if last_visit_dt else None,
    }