from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse, Response
from PIL import Image, ImageDraw, ImageFont

from backend.api.match_common import DEFAULT_ACTION_POINTS, _db, _resolve_set_credit_player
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
        dt = datetime.fromisoformat(str(val).strip().replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _format_display_date(raw_date: Any) -> str:
    if not raw_date:
        return ""
    s = str(raw_date).strip()
    dt = _parse_iso_dt(s)
    if dt:
        return dt.strftime("%d.%m.%Y")
    parts = s[:10].split("-")
    if len(parts) == 3 and all(p.isdigit() for p in parts):
        return f"{parts[2]}.{parts[1]}.{parts[0]}"
    return s


def _classify_action(action_title: str, points: float, payload: dict[str, Any] | None = None) -> tuple[str, bool]:
    title_l = (action_title or "").lower()
    payload = payload or {}
    cat_l = str(payload.get("category") or "").lower()

    is_negative = (
        points < 0
        or "ошиб" in title_l
        or "минус" in title_l
        or "аут" in title_l
        or "в сетку" in title_l
        or title_l.endswith("(-)")
    )

    if "скид" in title_l or "скид" in cat_l or "tip" in title_l or "tip" in cat_l:
        return "tip", is_negative
    if "подач" in title_l or "подач" in cat_l or "serve" in title_l or "serve" in cat_l:
        return "serve", is_negative
    return "attack", is_negative


def _resolve_match_team_for_player(
    match_row: dict[str, Any],
    player_id: str,
    default_team_by_game: dict[str, str],
) -> str | None:
    gid = str(match_row.get("game_id") or "")
    pid = str(player_id)
    team_id = default_team_by_game.get(gid)

    snap = match_row.get("rating_snapshot")
    subs = snap.get("substitutions_credit") if isinstance(snap, dict) else None
    if isinstance(subs, list):
        for sub in subs:
            if not isinstance(sub, dict):
                continue
            starter_id = str(sub.get("starter_player_id") or "").strip()
            sub_id = str(sub.get("substitute_player_id") or "").strip()
            full_set = bool(sub.get("played_full_set", False))
            credit_id = str(
                sub.get("credit_player_id")
                or _resolve_set_credit_player(starter_id, sub_id, full_set)
            ).strip()
            sub_team_id = str(sub.get("team_id") or "").strip() or None

            if pid == starter_id:
                if full_set:
                    return None
                return sub_team_id or team_id
            if pid == sub_id:
                if credit_id == sub_id:
                    return sub_team_id or team_id
                return None

    return team_id


async def _collect_day_report_payload(db, game_id: str, include_live_matches: bool = True) -> dict[str, Any]:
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
    all_matches = matches_res.data or []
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

    player_stats: dict[str, dict[str, Any]] = {}
    for pid in player_ids:
        player_stats[pid] = {
            "player_id": pid,
            "name": players_name_map.get(pid, pid),
            "attack_plus": 0,
            "attack_minus": 0,
            "tip_plus": 0,
            "tip_minus": 0,
            "serve_plus": 0,
            "serve_minus": 0,
            "net_score": 0,
            "trend": "flat",
        }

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
            "attack_plus": 0,
            "attack_minus": 0,
            "tip_plus": 0,
            "tip_minus": 0,
            "serve_plus": 0,
            "serve_minus": 0,
            "players": [],
            "activities_count": 0,
            "activities_weight": 0.0,
        }
        seen_players_by_team[tid] = set()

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
        payload = lg.get("payload") if isinstance(lg.get("payload"), dict) else {}
        if details.get("action_type") == "substitution" or payload.get("action_type") == "substitution":
            continue

        pid = str(lg.get("player_id") or details.get("player_id") or payload.get("player_id") or "")
        act_id = str(lg.get("action_id") or details.get("action_id") or payload.get("action_id") or "")
        act_meta = actions_map.get(act_id) or {
            "title": str(lg.get("action_type") or details.get("action_type") or payload.get("action_type") or "Действие"),
            "points": float(payload.get("weight") if payload.get("weight") is not None else DEFAULT_ACTION_POINTS),
        }
        pts = float(act_meta["points"])
        bucket, is_neg = _classify_action(act_meta["title"], pts, payload)

        if pid in player_stats:
            if bucket == "tip":
                if is_neg:
                    player_stats[pid]["tip_minus"] += 1
                    player_stats[pid]["net_score"] -= 1
                else:
                    player_stats[pid]["tip_plus"] += 1
                    player_stats[pid]["net_score"] += 1
            elif bucket == "serve":
                if is_neg:
                    player_stats[pid]["serve_minus"] += 1
                    player_stats[pid]["net_score"] -= 1
                else:
                    player_stats[pid]["serve_plus"] += 1
                    player_stats[pid]["net_score"] += 1
            else:
                if is_neg:
                    player_stats[pid]["attack_minus"] += 1
                    player_stats[pid]["net_score"] -= 1
                else:
                    player_stats[pid]["attack_plus"] += 1
                    player_stats[pid]["net_score"] += 1

        tid = player_to_team.get(pid)
        if tid and tid in stats_by_team:
            stats_by_team[tid]["activities_count"] += 1
            stats_by_team[tid]["activities_weight"] = round(
                stats_by_team[tid]["activities_weight"] + pts, 2
            )
            if bucket == "tip":
                if is_neg:
                    stats_by_team[tid]["tip_minus"] += 1
                else:
                    stats_by_team[tid]["tip_plus"] += 1
            elif bucket == "serve":
                if is_neg:
                    stats_by_team[tid]["serve_minus"] += 1
                else:
                    stats_by_team[tid]["serve_plus"] += 1
            else:
                if is_neg:
                    stats_by_team[tid]["attack_minus"] += 1
                else:
                    stats_by_team[tid]["attack_plus"] += 1

    for p_row in player_stats.values():
        if p_row["net_score"] > 0:
            p_row["trend"] = "up"
        elif p_row["net_score"] < 0:
            p_row["trend"] = "down"
        else:
            p_row["trend"] = "flat"

    statistics = sorted(
        player_stats.values(),
        key=lambda r: (
            -(r["attack_plus"] + r["tip_plus"] + r["serve_plus"]),
            -r["net_score"],
            r["name"].lower(),
        ),
    )

    allowed_statuses = {"finished", "live"} if include_live_matches else {"finished"}
    relevant_matches = [
        m for m in all_matches
        if str(m.get("match_status") or "").strip().lower() in allowed_statuses
    ]

    for m in relevant_matches:
        st = str(m.get("match_status") or "").strip().lower()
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

        if st == "finished":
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

    standings = list(stats_by_team.values())
    for row in standings:
        row["goal_diff"] = row["goals_for"] - row["goals_against"]
        row["players"].sort(key=lambda p: p["name"].lower())

    standings.sort(
        key=lambda r: (
            -r["points"],
            -r["goal_diff"],
            -r["goals_for"],
            r["name"].lower(),
        )
    )

    live_matches = [
        {
            "id": m.get("id"),
            "match_order": m.get("match_order"),
            "set_number": m.get("set_number"),
            "team_a_id": m.get("team_a_id"),
            "team_b_id": m.get("team_b_id"),
            "team_a_score": int(m.get("team_a_score") or 0),
            "team_b_score": int(m.get("team_b_score") or 0),
            "match_status": m.get("match_status"),
        }
        for m in all_matches
        if str(m.get("match_status") or "").strip().lower() == "live"
    ]

    return {
        "success": True,
        "game_id": str(game_id),
        "status": game.get("status") or "open",
        "date": _format_display_date(game.get("date")),
        "header_title": game.get("title") or "VOLLEYBALL ALMATY | S+",
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "live_matches": live_matches,
        "statistics": statistics,
        "standings": standings,
        "teams": [
            {
                "team_id": s["team_id"],
                "name": s["name"],
                "players": [p["name"] for p in s["players"]],
            }
            for s in standings
        ],
    }


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size=size)
        except OSError:
            continue
    return ImageFont.load_default()


def _render_report_png(data: dict[str, Any]) -> bytes:
    stats = data.get("statistics") or []
    standings = data.get("standings") or []
    teams = data.get("teams") or []

    width = 960
    header_h = 110
    stat_row_h = 34
    stand_row_h = 36
    max_team_players = max([len(t.get("players") or []) for t in teams] + [1])
    teams_card_h = 56 + max_team_players * 26

    height = (
        header_h
        + 68
        + max(1, len(stats)) * stat_row_h
        + 76
        + max(1, len(standings)) * stand_row_h
        + 72
        + teams_card_h
        + 40
    )

    img = Image.new("RGB", (width, height), color=(7, 19, 41))
    draw = ImageDraw.Draw(img)

    font_brand = _load_font(28, bold=True)
    font_date = _load_font(18, bold=True)
    font_sec = _load_font(16, bold=True)
    font_th = _load_font(14, bold=True)
    font_cell = _load_font(14, bold=False)
    font_cell_bold = _load_font(14, bold=True)

    header_text = str(data.get("header_title") or "VOLLEYBALL ALMATY | S+").upper()
    draw.text((36, 28), header_text, fill=(238, 244, 255), font=font_brand)
    if data.get("date"):
        date_str = str(data["date"])
        bbox = draw.textbbox((0, 0), date_str, font=font_date)
        draw.text((width - 36 - (bbox[2] - bbox[0]), 34), date_str, fill=(142, 168, 214), font=font_date)

    y = header_h
    draw.text((36, y), "STATISTICS", fill=(74, 163, 255), font=font_sec)
    y += 28

    col_x = [36, 360, 520, 680, 860]
    headers_stat = ["Игрок", "Атака (+/-)", "Скидка (+/-)", "Подача (+/-)", ""]
    draw.rectangle([36, y, width - 36, y + 32], fill=(13, 33, 71))
    for idx, h in enumerate(headers_stat):
        draw.text((col_x[idx] + 10, y + 8), h, fill=(142, 168, 214), font=font_th)
    y += 32

    for idx, row in enumerate(stats):
        bg = (16, 35, 71) if idx % 2 == 0 else (11, 26, 54)
        draw.rectangle([36, y, width - 36, y + stat_row_h], fill=bg)
        draw.text((col_x[0] + 10, y + 9), str(row.get("name") or ""), fill=(238, 244, 255), font=font_cell_bold)
        draw.text((col_x[1] + 10, y + 9), f"{row.get('attack_plus', 0)} /{row.get('attack_minus', 0)}", fill=(238, 244, 255), font=font_cell)
        draw.text((col_x[2] + 10, y + 9), f"{row.get('tip_plus', 0)} /{row.get('tip_minus', 0)}", fill=(238, 244, 255), font=font_cell)
        draw.text((col_x[3] + 10, y + 9), f"{row.get('serve_plus', 0)} /{row.get('serve_minus', 0)}", fill=(238, 244, 255), font=font_cell)

        trend = row.get("trend")
        if trend == "up":
            draw.text((col_x[4] + 12, y + 8), "▲", fill=(34, 197, 94), font=font_cell_bold)
        elif trend == "down":
            draw.text((col_x[4] + 12, y + 8), "▼", fill=(239, 68, 68), font=font_cell_bold)
        else:
            draw.text((col_x[4] + 14, y + 8), "•", fill=(148, 163, 184), font=font_cell_bold)
        y += stat_row_h

    y += 24
    draw.text((36, y), "STANDINGS", fill=(74, 163, 255), font=font_sec)
    y += 28

    stand_x = [36, 310, 365, 440, 565, 690, 815, 880]
    headers_stand = ["Команда", "И", "В/П", "Атака", "Скидка", "Подача", "+/-", "О"]
    draw.rectangle([36, y, width - 36, y + 32], fill=(13, 33, 71))
    for idx, h in enumerate(headers_stand):
        draw.text((stand_x[idx] + 6, y + 8), h, fill=(142, 168, 214), font=font_th)
    y += 32

    for idx, s in enumerate(standings):
        bg = (16, 35, 71) if idx % 2 == 0 else (11, 26, 54)
        draw.rectangle([36, y, width - 36, y + stand_row_h], fill=bg)
        diff_val = int(s.get("goal_diff") or 0)
        diff_str = f"+{diff_val}" if diff_val > 0 else str(diff_val)
        vals = [
            str(s.get("name") or ""),
            str(s.get("played", 0)),
            f"{s.get('wins', 0)}/{s.get('losses', 0)}",
            f"{s.get('attack_plus', 0)} /{s.get('attack_minus', 0)}",
            f"{s.get('tip_plus', 0)} /{s.get('tip_minus', 0)}",
            f"{s.get('serve_plus', 0)} /{s.get('serve_minus', 0)}",
            diff_str,
            str(s.get("points", 0)),
        ]
        for idx_c, v in enumerate(vals):
            fnt = font_cell_bold if idx_c in (0, 7) else font_cell
            draw.text((stand_x[idx_c] + 6, y + 9), v, fill=(238, 244, 255), font=fnt)
        y += stand_row_h

    y += 24
    draw.text((36, y), "TEAMS", fill=(74, 163, 255), font=font_sec)
    y += 28

    if teams:
        gap = 16
        total_w = width - 72
        card_w = (total_w - gap * (len(teams) - 1)) // len(teams)
        for idx_t, t in enumerate(teams):
            x0 = 36 + idx_t * (card_w + gap)
            x1 = x0 + card_w
            draw.rectangle([x0, y, x1, y + teams_card_h], fill=(16, 35, 71), outline=(45, 82, 138))
            t_title = str(t.get("name") or "").upper()
            tb = draw.textbbox((0, 0), t_title, font=font_cell_bold)
            draw.text((x0 + max(8, (card_w - (tb[2] - tb[0])) // 2), y + 10), t_title, fill=(74, 163, 255), font=font_cell_bold)
            draw.line([x0 + 12, y + 36, x1 - 12, y + 36], fill=(45, 82, 138), width=1)

            py = y + 44
            for p_name in (t.get("players") or []):
                p_str = str(p_name)
                pb = draw.textbbox((0, 0), p_str, font=font_cell)
                draw.text((x0 + max(8, (card_w - (pb[2] - pb[0])) // 2), py), p_str, fill=(238, 244, 255), font=font_cell)
                py += 26

    out = BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


@router.get("/day/{game_id}/live")
async def get_live_day_report(game_id: str):
    db = get_db()
    payload = await _collect_day_report_payload(db, game_id, include_live_matches=True)
    return JSONResponse(payload)


@router.get("/day/{game_id}/image.png")
async def get_day_report_image(game_id: str, include_live: bool = Query(default=True)):
    db = get_db()
    payload = await _collect_day_report_payload(db, game_id, include_live_matches=include_live)
    png_bytes = _render_report_png(payload)
    return Response(
        content=png_bytes,
        media_type="image/png",
        headers={"Content-Disposition": f'inline; filename="report_{game_id}.png"'},
    )


@router.get("/day/{game_id}/teams")
async def get_day_teams_report(
    game_id: str,
    user: dict = Depends(get_current_user),
):
    db = get_db()
    payload = await _collect_day_report_payload(db, game_id, include_live_matches=False)
    return {
        "success": True,
        "game_id": game_id,
        "status": payload.get("status"),
        "standings": payload.get("standings", []),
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

    if filtered_game_ids:
        matches_res = await _db(
            lambda: db.table("game_matches")
            .select("game_id, team_a_id, team_b_id, team_a_score, team_b_score, match_status, rating_snapshot")
            .in_("game_id", list(filtered_game_ids))
            .eq("match_status", "finished")
            .execute()
        )
        for m in (matches_res.data or []):
            ptid = _resolve_match_team_for_player(m, pid_str, team_by_game)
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