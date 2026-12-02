from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse

from backend.modules.gameplay.common import _db
from backend.core.db import get_db

router = APIRouter(tags=["day-report"])


def _is_minus_action(title: str, points: Any) -> bool:
    try:
        if points is not None and float(points) < 0:
            return True
    except (TypeError, ValueError):
        pass
    low = title.lower()
    return any(marker in low for marker in ("ошиб", "минус", "error", "fault"))


async def build_open_day_report(db, game_id: str) -> dict[str, Any]:
    g_res = await _db(lambda: db.table("games").select("*").eq("id", game_id).execute())
    if not g_res.data:
        raise HTTPException(status_code=404, detail="Игра не найдена")
    game = g_res.data[0]
    chat_id = game.get("chat_id")

    teams_res, lineups_res, matches_res, logs_res, actions_res = await asyncio.gather(
        _db(lambda: db.table("game_teams").select("*").eq("game_id", game_id).execute()),
        _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute()),
        _db(lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()),
        _db(lambda: db.table("game_action_logs").select("*").eq("game_id", game_id).execute()),
        _db(
            lambda: db.table("community_actions").select("*").eq("chat_id", chat_id).execute()
            if chat_id is not None
            else type("obj", (), {"data": []})()
        ),
    )

    teams = teams_res.data or []
    lineups = lineups_res.data or []
    matches = matches_res.data or []
    logs = logs_res.data or []
    actions = actions_res.data or []

    player_ids = {
        str(row["player_id"])
        for row in lineups
        if row.get("player_id") is not None
    } | {
        str(lg["player_id"])
        for lg in logs
        if lg.get("player_id") is not None
    }

    players_map: dict[str, dict[str, Any]] = {}
    if player_ids:
        p_res = await _db(
            lambda: db.table("players").select("*").in_("id", list(player_ids)).execute()
        )
        for p in (p_res.data or []):
            if p.get("id") is not None:
                players_map[str(p["id"])] = p

    action_meta_by_id = {str(a["id"]): a for a in actions if a.get("id") is not None}

    stats_by_player: dict[str, dict[str, Any]] = {}
    for pid in sorted(player_ids):
        p_row = players_map.get(pid) or {}
        stats_by_player[pid] = {
            "player_id": pid,
            "name": p_row.get("name") or f"Игрок {pid[:6]}",
            "attack_plus": 0,
            "attack_minus": 0,
            "tip_plus": 0,
            "tip_minus": 0,
            "serve_plus": 0,
            "serve_minus": 0,
            "net_score": 0,
            "trend": "flat",
        }

    for lg in logs:
        pid = str(lg.get("player_id") or "")
        if pid not in stats_by_player:
            continue
        a_meta = action_meta_by_id.get(str(lg.get("action_id") or "")) or {}
        title = str(a_meta.get("title") or a_meta.get("name") or lg.get("action_type") or "")
        category = str(a_meta.get("category") or "").lower()
        is_minus = _is_minus_action(title, a_meta.get("points"))

        if "скид" in title.lower() or "tip" in category or "скид" in category:
            if is_minus:
                stats_by_player[pid]["tip_minus"] += 1
                stats_by_player[pid]["net_score"] -= 1
            else:
                stats_by_player[pid]["tip_plus"] += 1
                stats_by_player[pid]["net_score"] += 1
        elif "подач" in title.lower() or "serve" in category or "подач" in category:
            if is_minus:
                stats_by_player[pid]["serve_minus"] += 1
                stats_by_player[pid]["net_score"] -= 1
            else:
                stats_by_player[pid]["serve_plus"] += 1
                stats_by_player[pid]["net_score"] += 1
        else:
            if is_minus:
                stats_by_player[pid]["attack_minus"] += 1
                stats_by_player[pid]["net_score"] -= 1
            else:
                stats_by_player[pid]["attack_plus"] += 1
                stats_by_player[pid]["net_score"] += 1

    for row in stats_by_player.values():
        if row["net_score"] > 0:
            row["trend"] = "up"
        elif row["net_score"] < 0:
            row["trend"] = "down"
        else:
            row["trend"] = "flat"

    statistics = sorted(
        stats_by_player.values(),
        key=lambda x: (
            x["net_score"],
            x["attack_plus"] + x["tip_plus"] + x["serve_plus"],
            x["name"],
        ),
        reverse=True,
    )

    team_player_ids_map: dict[str, list[str]] = {
        str(t["id"]): [] for t in teams if t.get("id") is not None
    }
    for l in lineups:
        tid = str(l.get("team_id") or "")
        pid = str(l.get("player_id") or "")
        if tid in team_player_ids_map and pid in stats_by_player:
            if pid not in team_player_ids_map[tid]:
                team_player_ids_map[tid].append(pid)

    standings_map: dict[str, dict[str, Any]] = {}
    for t in teams:
        tid = str(t["id"])
        t_pids = team_player_ids_map.get(tid) or []
        p_rows = [stats_by_player[pid] for pid in t_pids if pid in stats_by_player]
        player_names = sorted({r["name"] for r in p_rows})
        standings_map[tid] = {
            "team_id": tid,
            "team_name": t.get("name") or "Команда",
            "played": 0,
            "wins": 0,
            "losses": 0,
            "attack_plus": sum(r["attack_plus"] for r in p_rows),
            "attack_minus": sum(r["attack_minus"] for r in p_rows),
            "tip_plus": sum(r["tip_plus"] for r in p_rows),
            "tip_minus": sum(r["tip_minus"] for r in p_rows),
            "serve_plus": sum(r["serve_plus"] for r in p_rows),
            "serve_minus": sum(r["serve_minus"] for r in p_rows),
            "diff": 0,
            "points": 0,
            "players": player_names,
        }

    for m in matches:
        st = str(m.get("match_status") or "").lower()
        if st not in ("finished", "live"):
            continue
        a_id = str(m.get("team_a_id") or "")
        b_id = str(m.get("team_b_id") or "")
        sa = int(m.get("team_a_score") or 0)
        sb = int(m.get("team_b_score") or 0)

        if a_id in standings_map:
            standings_map[a_id]["played"] += 1
            standings_map[a_id]["diff"] += sa - sb
        if b_id in standings_map:
            standings_map[b_id]["played"] += 1
            standings_map[b_id]["diff"] += sb - sa

        if st == "finished" and a_id in standings_map and b_id in standings_map:
            if sa > sb:
                standings_map[a_id]["wins"] += 1
                standings_map[a_id]["points"] += 3
                standings_map[b_id]["losses"] += 1
            elif sb > sa:
                standings_map[b_id]["wins"] += 1
                standings_map[b_id]["points"] += 3
                standings_map[a_id]["losses"] += 1

    standings = sorted(
        standings_map.values(),
        key=lambda x: (x["points"], x["diff"]),
        reverse=True,
    )

    return {
        "game_id": str(game_id),
        "status": game.get("status") or "open",
        "date": game.get("date") or "",
        "header_title": game.get("league_title") or "VOLLEYBALL ALMATY | S+",
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "statistics": statistics,
        "standings": standings,
        "teams": [
            {"team_id": s["team_id"], "team_name": s["team_name"], "players": s["players"]}
            for s in standings
        ],
    }


@router.get("/api/games/{game_id}/live-report")
async def get_live_day_report(game_id: str):
    db = get_db()
    data = await build_open_day_report(db, game_id)
    return JSONResponse(data)


@router.get("/live/{game_id}")
async def open_live_report_page(game_id: str):
    html_path = Path(__file__).resolve().parents[2] / "docs" / "live-report.html"
    if not html_path.exists():
        raise HTTPException(status_code=404, detail="Страница live-отчёта не найдена")
    return FileResponse(html_path, media_type="text/html")


@router.get("/api/games/{game_id}/report.png")
async def get_day_report_png(game_id: str, download: bool = Query(default=False)):
    db = get_db()
    _report = await build_open_day_report(db, game_id)
    raise HTTPException(
        status_code=501,
        detail="Подключите рендерер PNG (Playwright/Pillow) в get_day_report_png",
    )

