from __future__ import annotations

from collections import defaultdict
import html
from typing import Any


def build_rich_table(
    caption: str,
    headers: list[str],
    rows: list[list[str]],
    alignments: list[str] | None = None,
    bordered: bool = True,
    striped: bool = True,
    row_bgcolors: list[str | None] | None = None,
    cell_bgcolors: list[list[str | None]] | None = None,
) -> str:
    aligns = alignments or ["left"] * len(headers)
    b_attr = ' bordered="true"' if bordered else ""
    s_attr = ' striped="true"' if striped else ""

    th_html = "".join(
        f'<th align="{aligns[idx] if idx < len(aligns) else "left"}">{html.escape(col)}</th>'
        for idx, col in enumerate(headers)
    )
    tr_list: list[str] = []
    for r_idx, row in enumerate(rows):
        row_bg = (
            row_bgcolors[r_idx]
            if row_bgcolors is not None and r_idx < len(row_bgcolors)
            else None
        )
        row_bg_attr = f' bgcolor="{html.escape(row_bg)}"' if row_bg else ""

        td_parts: list[str] = []
        for c_idx, val in enumerate(row):
            align = aligns[c_idx] if c_idx < len(aligns) else "left"
            cell_bg = None
            if (
                cell_bgcolors is not None
                and r_idx < len(cell_bgcolors)
                and c_idx < len(cell_bgcolors[r_idx])
            ):
                cell_bg = cell_bgcolors[r_idx][c_idx]
            effective_bg = cell_bg or row_bg
            cell_bg_attr = (
                f' bgcolor="{html.escape(effective_bg)}"' if effective_bg else ""
            )
            td_parts.append(
                f'<td align="{align}"{cell_bg_attr}>{html.escape(val)}</td>'
            )

        tr_list.append(f"<tr{row_bg_attr}>{''.join(td_parts)}</tr>")

    return (
        f"<table{b_attr}{s_attr}>"
        f"<caption>{html.escape(caption)}</caption>"
        f"<tr>{th_html}</tr>"
        f"{''.join(tr_list)}"
        f"</table>"
    )


def _detect_stat_bucket(row: dict[str, Any]) -> str | None:
    details = row.get("details") if isinstance(row.get("details"), dict) else {}
    raw_cat = (
        str(details.get("category") or details.get("stat_type") or "")
        .strip()
        .lower()
    )
    title = str(row.get("action_title") or "").strip().lower()
    combined = f"{raw_cat} {title}"

    if "атак" in combined or "attack" in combined:
        return "attack"
    if "скид" in combined or "drop" in combined or "tip" in combined:
        return "drop"
    if "подач" in combined or "serve" in combined or "ace" in combined:
        return "serve"
    return None


def _is_positive_action(row: dict[str, Any]) -> bool:
    details = row.get("details") if isinstance(row.get("details"), dict) else {}
    sign_val = (
        str(
            details.get("sign")
            or details.get("result")
            or details.get("outcome")
            or ""
        )
        .strip()
        .lower()
    )

    if sign_val in {"+", "plus", "win", "success", "point", "good", "scored"}:
        return True
    if sign_val in {"-", "minus", "error", "miss", "fault", "out", "net"}:
        return False

    title = str(row.get("action_title") or "").strip()
    if title.endswith("(+)") or " +" in title or title.startswith("+"):
        return True
    if title.endswith("(-)") or " -" in title or title.startswith("-"):
        return False

    try:
        return float(row.get("points") or 0) >= 0
    except (TypeError, ValueError):
        return True


def _weighted_action_delta(row: dict[str, Any], is_positive: bool) -> float:
    raw_pts = row.get("points")
    try:
        pts = float(raw_pts) if raw_pts is not None else 1.0
    except (TypeError, ValueError):
        pts = 1.0

    if pts == 0.0:
        pts = 1.0

    # Если вес активности задан положительным числом, знак определяется направлением действия (+/-)
    if pts > 0:
        return pts if is_positive else -pts
    return pts if not is_positive else abs(pts)


def build_player_stats_rows(
    action_logs: list[dict[str, Any]],
    teams_rows: list[dict[str, Any]],
    players_by_team: dict[str, list[str]] | None = None,
) -> list[list[str]]:
    per_player: dict[str, dict[str, dict[str, int]]] = defaultdict(
        lambda: {
            "attack": {"plus": 0, "minus": 0},
            "drop": {"plus": 0, "minus": 0},
            "serve": {"plus": 0, "minus": 0},
        }
    )
    weighted_score: dict[str, float] = defaultdict(float)
    ordered_players: list[str] = []

    for t in teams_rows:
        for name in (players_by_team or {}).get(str(t["id"]), []):
            if name and name not in ordered_players:
                ordered_players.append(name)

    for log in action_logs:
        player_name = str(log.get("player_name") or "").strip()
        if not player_name:
            continue
        if player_name not in ordered_players:
            ordered_players.append(player_name)

        is_pos = _is_positive_action(log)
        weighted_score[player_name] += _weighted_action_delta(log, is_pos)

        bucket = _detect_stat_bucket(log)
        if bucket is None:
            continue

        if is_pos:
            per_player[player_name][bucket]["plus"] += 1
        else:
            per_player[player_name][bucket]["minus"] += 1

    sorted_players = sorted(
        ordered_players,
        key=lambda name: (
            weighted_score[name],
            sum(per_player[name][b]["plus"] for b in ("attack", "drop", "serve"))
            - sum(per_player[name][b]["minus"] for b in ("attack", "drop", "serve")),
            name,
        ),
        reverse=True,
    )

    rows: list[list[str]] = []
    for name in sorted_players:
        st = per_player[name]
        atk_p, atk_m = st["attack"]["plus"], st["attack"]["minus"]
        drp_p, drp_m = st["drop"]["plus"], st["drop"]["minus"]
        srv_p, srv_m = st["serve"]["plus"], st["serve"]["minus"]

        total_plus = atk_p + drp_p + srv_p
        total_minus = atk_m + drp_m + srv_m
        if total_plus > total_minus:
            trend = "▲"
        elif total_minus > total_plus:
            trend = "▼"
        else:
            trend = "•"

        rows.append(
            [
                name,
                f"{atk_p} /{atk_m}",
                f"{drp_p} /{drp_m}",
                f"{srv_p} /{srv_m}",
                trend,
            ]
        )

    return rows


def _build_team_action_totals(
    action_logs: list[dict[str, Any]] | None,
    teams_rows: list[dict[str, Any]],
    players_by_team: dict[str, list[str]] | None = None,
) -> dict[str, dict[str, dict[str, int]]]:
    totals: dict[str, dict[str, dict[str, int]]] = {
        str(t["id"]): {
            "attack": {"plus": 0, "minus": 0},
            "drop": {"plus": 0, "minus": 0},
            "serve": {"plus": 0, "minus": 0},
        }
        for t in teams_rows
    }
    if not action_logs:
        return totals

    player_to_team_id: dict[str, str] = {}
    for tid, names in (players_by_team or {}).items():
        for pname in names:
            if pname and pname not in player_to_team_id:
                player_to_team_id[pname] = str(tid)

    for log in action_logs:
        bucket = _detect_stat_bucket(log)
        if bucket is None:
            continue

        details = log.get("details") if isinstance(log.get("details"), dict) else {}
        tid = str(details.get("team_id") or "").strip()
        if not tid or tid not in totals:
            pname = str(log.get("player_name") or "").strip()
            tid = player_to_team_id.get(pname, "")
        if tid not in totals:
            continue

        if _is_positive_action(log):
            totals[tid][bucket]["plus"] += 1
        else:
            totals[tid][bucket]["minus"] += 1

    return totals


def _build_live_header_block(
    game: dict[str, Any],
    teams_rows: list[dict[str, Any]],
    matches_rows: list[dict[str, Any]],
) -> str:
    team_names: dict[str, str] = {
        str(t["id"]): str(t.get("name") or "Команда") for t in teams_rows
    }
    game_status = str(game.get("status") or "").strip().lower()
    is_live = game_status == "live" or any(
        str(m.get("match_status") or "").strip().lower() == "live"
        for m in matches_rows
    )

    live_match = next(
        (
            m
            for m in matches_rows
            if str(m.get("match_status") or "").strip().lower() == "live"
        ),
        None,
    )
    target_match = live_match or (matches_rows[-1] if matches_rows else None)

    if target_match:
        left_name = team_names.get(str(target_match.get("team_a_id") or ""), "Команда А")
        right_name = team_names.get(str(target_match.get("team_b_id") or ""), "Команда Б")
        score_a = int(target_match.get("team_a_score") or 0)
        score_b = int(target_match.get("team_b_score") or 0)
        match_label = f"{left_name} {score_a}:{score_b} {right_name}"
    else:
        match_label = "Ожидание матча"

    status_cell = (
        '🔴 <marquee behavior="alternate" scrollamount="2" data-live-blink="true">Live</marquee>'
        if is_live
        else "⏸ Офлайн"
    )

    live_table_html = (
        '<table bordered="true" striped="false">'
        "<caption>LIVE</caption>"
        '<tr><th align="center">Статус</th><th align="center">Матч / Счёт</th></tr>'
        f'<tr bgcolor="#2b1114">'
        f'<td align="center" bgcolor="#4a1419">{status_cell}</td>'
        f'<td align="center" bgcolor="#2b1114"><b>{html.escape(match_label)}</b></td>'
        "</tr>"
        "</table>"
    )
    return live_table_html


def format_live_table_rich_html(
    game: dict[str, Any],
    teams_rows: list[dict[str, Any]],
    matches_rows: list[dict[str, Any]],
    players_by_team: dict[str, list[str]] | None = None,
    stats_rows: list[list[str]] | None = None,
    action_logs: list[dict[str, Any]] | None = None,
) -> str:
    title = str(game.get("title") or "VOLLEYBALL ALMATY | S+")
    game_date = str(game.get("game_date") or "")

    parts: list[str] = [f"<h4>{html.escape(title)}</h4>"]
    if game_date:
        parts.append(f"<p><b>{html.escape(game_date)}</b></p>")

    # Верхняя лайв-таблица
    parts.append(_build_live_header_block(game, teams_rows, matches_rows))

    # STATISTICS (отсортировано по взвешенной сумме активностей)
    stat_rows = list(stats_rows) if stats_rows else []
    if not stat_rows and action_logs:
        stat_rows = build_player_stats_rows(
            action_logs=action_logs,
            teams_rows=teams_rows,
            players_by_team=players_by_team,
        )
    if not stat_rows:
        seen_names: list[str] = []
        for t in teams_rows:
            for name in (players_by_team or {}).get(str(t["id"]), []):
                if name not in seen_names:
                    seen_names.append(name)
        stat_rows = [[name, "0 / 0", "0 / 0", "0 / 0", "•"] for name in seen_names]

    if stat_rows:
        stat_row_bgs = [
            "#162a22" if idx == 0 else None for idx in range(len(stat_rows))
        ]
        parts.append(
            build_rich_table(
                caption="STATISTICS",
                headers=["Игрок", "Атака (+/-)", "Скидка (+/-)", "Подача (+/-)", ""],
                rows=stat_rows,
                alignments=["left", "center", "center", "center", "center"],
                bordered=True,
                striped=True,
                row_bgcolors=stat_row_bgs,
            )
        )

    # STANDINGS
    team_names: dict[str, str] = {
        str(t["id"]): str(t.get("name") or "Команда") for t in teams_rows
    }
    team_stats: dict[str, dict[str, int]] = {
        str(t["id"]): {
            "played": 0,
            "wins": 0,
            "losses": 0,
            "pts_for": 0,
            "pts_against": 0,
            "points": 0,
        }
        for t in teams_rows
    }

    for m in matches_rows:
        if m.get("match_status") != "finished":
            continue
        a_id = str(m.get("team_a_id") or "")
        b_id = str(m.get("team_b_id") or "")
        if a_id not in team_stats or b_id not in team_stats:
            continue
        sa = int(m.get("team_a_score") or 0)
        sb = int(m.get("team_b_score") or 0)

        team_stats[a_id]["played"] += 1
        team_stats[b_id]["played"] += 1
        team_stats[a_id]["pts_for"] += sa
        team_stats[a_id]["pts_against"] += sb
        team_stats[b_id]["pts_for"] += sb
        team_stats[b_id]["pts_against"] += sa

        if sa > sb:
            team_stats[a_id]["wins"] += 1
            team_stats[b_id]["losses"] += 1
            team_stats[a_id]["points"] += 3 if sa - sb >= 2 else 2
            team_stats[b_id]["points"] += 1 if sb - sa == 1 else 0
        elif sb > sa:
            team_stats[b_id]["wins"] += 1
            team_stats[a_id]["losses"] += 1
            team_stats[b_id]["points"] += 3 if sb - sa >= 2 else 2
            team_stats[a_id]["points"] += 1 if sa - sb == 1 else 0

    team_actions = _build_team_action_totals(
        action_logs=action_logs,
        teams_rows=teams_rows,
        players_by_team=players_by_team,
    )

    sorted_teams = sorted(
        teams_rows,
        key=lambda t: (
            team_stats.get(str(t["id"]), {}).get("points", 0),
            team_stats.get(str(t["id"]), {}).get("pts_for", 0)
            - team_stats.get(str(t["id"]), {}).get("pts_against", 0),
        ),
        reverse=True,
    )
    standings_rows: list[list[str]] = []
    standings_row_bgs: list[str | None] = []
    for idx, t in enumerate(sorted_teams):
        tid = str(t["id"])
        st = team_stats.get(tid, {})
        act = team_actions.get(tid, {})
        diff = st.get("pts_for", 0) - st.get("pts_against", 0)
        diff_str = f"+{diff}" if diff > 0 else str(diff)

        atk = act.get("attack", {"plus": 0, "minus": 0})
        drp = act.get("drop", {"plus": 0, "minus": 0})
        srv = act.get("serve", {"plus": 0, "minus": 0})

        standings_rows.append(
            [
                team_names[tid],
                str(st.get("played", 0)),
                f"{st.get('wins', 0)}/{st.get('losses', 0)}",
                f"{atk['plus']}/{atk['minus']}",
                f"{drp['plus']}/{drp['minus']}",
                f"{srv['plus']}/{srv['minus']}",
                diff_str,
                str(st.get("points", 0)),
            ]
        )
        standings_row_bgs.append("#162a22" if idx == 0 else None)

    if standings_rows:
        parts.append(
            build_rich_table(
                caption="STANDINGS",
                headers=["Команда", "И", "В/П", "Атака", "Скидка", "Подача", "+/-", "О"],
                rows=standings_rows,
                alignments=["left", "center", "center", "center", "center", "center", "right", "center"],
                bordered=True,
                striped=True,
                row_bgcolors=standings_row_bgs,
            )
        )

    # TEAMS — каждая команда отдельной таблицей
    team_palette = ["#132238", "#261936", "#142c24", "#2e2112"]
    for t_idx, t in enumerate(teams_rows):
        team_name = str(t.get("name") or f"Команда {t_idx + 1}")
        roster = (players_by_team or {}).get(str(t["id"]), [])
        roster_rows = [[name] for name in roster] if roster else [["—"]]
        bg = team_palette[t_idx % len(team_palette)]
        parts.append(
            build_rich_table(
                caption=f"СОСТАВ · {team_name}",
                headers=["Игрок"],
                rows=roster_rows,
                alignments=["left"],
                bordered=True,
                striped=False,
                row_bgcolors=[bg] * len(roster_rows),
            )
        )

    return "".join(parts)


def format_live_table_fallback_html(
    game: dict[str, Any],
    teams_rows: list[dict[str, Any]],
    matches_rows: list[dict[str, Any]],
) -> str:
    team_names: dict[str, str] = {
        str(t["id"]): str(t.get("name") or "Команда") for t in teams_rows
    }
    title = str(game.get("title") or "Матч")
    game_date = str(game.get("game_date") or "")
    start_time = str(game.get("start_time") or "")

    header_parts = [p for p in (title, game_date, start_time) if p]
    lines: list[str] = [f"<b>{html.escape(' · '.join(header_parts))}</b>"]

    if matches_rows:
        lines.append("")
        lines.append("<b>Матчи:</b>")
        for m in matches_rows:
            order = m.get("match_order", "")
            left_name = html.escape(team_names.get(str(m.get("team_a_id")), "Команда А"))
            right_name = html.escape(team_names.get(str(m.get("team_b_id")), "Команда Б"))
            score_a = m.get("team_a_score", 0)
            score_b = m.get("team_b_score", 0)
            status_mark = "✅" if m.get("match_status") == "finished" else "🏐"
            prefix = f"№{order} " if order != "" else ""
            lines.append(
                f"{status_mark} {html.escape(prefix)}{left_name} <b>{score_a}:{score_b}</b> {right_name}"
            )
    elif teams_rows:
        lines.append("")
        lines.append("<b>Команды:</b>")
        for idx, t in enumerate(teams_rows, start=1):
            lines.append(f"{idx}. {html.escape(str(t.get('name') or 'Команда'))}")

    return "\n".join(lines)
