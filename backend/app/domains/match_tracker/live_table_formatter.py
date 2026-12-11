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
) -> str:
    aligns = alignments or ["left"] * len(headers)
    b_attr = ' bordered="true"' if bordered else ""
    s_attr = ' striped="true"' if striped else ""

    th_html = "".join(
        f'<th align="{aligns[idx] if idx < len(aligns) else "left"}">{html.escape(col)}</th>'
        for idx, col in enumerate(headers)
    )
    tr_list: list[str] = []
    for row in rows:
        td_html = "".join(
            f'<td align="{aligns[idx] if idx < len(aligns) else "left"}">{html.escape(val)}</td>'
            for idx, val in enumerate(row)
        )
        tr_list.append(f"<tr>{td_html}</tr>")

    return (
        f"<table{b_attr}{s_attr}>"
        f"<caption>{html.escape(caption)}</caption>"
        f"<tr>{th_html}</tr>"
        f"{''.join(tr_list)}"
        f"</table>"
    )


def _detect_stat_bucket(row: dict[str, Any]) -> str | None:
    details = row.get("details") if isinstance(row.get("details"), dict) else {}
    raw_cat = str(details.get("category") or details.get("stat_type") or "").strip().lower()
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
    sign_val = str(
        details.get("sign")
        or details.get("result")
        or details.get("outcome")
        or ""
    ).strip().lower()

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

        bucket = _detect_stat_bucket(log)
        if bucket is None:
            continue

        if _is_positive_action(log):
            per_player[player_name][bucket]["plus"] += 1
        else:
            per_player[player_name][bucket]["minus"] += 1

    rows: list[list[str]] = []
    for name in ordered_players:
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

    # STATISTICS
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
        parts.append(
            build_rich_table(
                caption="STATISTICS",
                headers=["Игрок", "Атака (+/-)", "Скидка (+/-)", "Подача (+/-)", ""],
                rows=stat_rows,
                alignments=["left", "center", "center", "center", "center"],
                bordered=True,
                striped=True,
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
    for t in sorted_teams:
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

    if standings_rows:
        parts.append(
            build_rich_table(
                caption="STANDINGS",
                headers=["Команда", "И", "В/П", "Атака", "Скидка", "Подача", "+/-", "О"],
                rows=standings_rows,
                alignments=["left", "center", "center", "center", "center", "center", "right", "center"],
                bordered=True,
                striped=True,
            )
        )

    # TEAMS
    if teams_rows:
        team_headers = [str(t.get("name") or "Команда") for t in teams_rows]
        cols = [(players_by_team or {}).get(str(t["id"]), []) for t in teams_rows]
        max_len = max((len(c) for c in cols), default=0)
        team_rows: list[list[str]] = [
            [col[r_idx] if r_idx < len(col) else "" for col in cols]
            for r_idx in range(max_len)
        ]
        if team_rows:
            parts.append(
                build_rich_table(
                    caption="TEAMS",
                    headers=team_headers,
                    rows=team_rows,
                    alignments=["center"] * len(team_headers),
                    bordered=True,
                    striped=False,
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
