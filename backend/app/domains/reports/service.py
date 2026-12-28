from __future__ import annotations

from collections import defaultdict
import logging
import math
from typing import Any, Dict, List, Optional, Protocol, Set, Tuple

from .schemas import (
    CommunityActionStatOut,
    DayTeamStandingRowOut,
    GameReportDetailsOut,
    PersonalReportStatsOut,
    PlayerMatchActionRowOut,
    ReportGameSummaryOut,
    ReportsOverviewOut,
    TeamRosterMemberOut,
)

logger = logging.getLogger(__name__)

_FINISHED_MATCH_STATUSES = frozenset({"finished", "completed", "done"})


def _normalize_username(value: Any) -> Optional[str]:
    if value is None:
        return None
    cleaned = str(value).strip().lstrip("@").strip()
    return cleaned or None


def _normalize_name(value: Any, fallback: str) -> str:
    if value is None:
        return fallback
    cleaned = " ".join(str(value).strip().split())
    return cleaned or fallback


def _safe_int(value: Any, default: int = 0) -> int:
    if value is None or isinstance(value, bool):
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _safe_float(value: Any, default: float = 0.0) -> float:
    if value is None or isinstance(value, bool):
        return default
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return default
    return parsed if math.isfinite(parsed) else default


class ReportsRepositoryProtocol(Protocol):
    async def resolve_community_player_id(
        self,
        community_id: str,
        tg_user_id: int,
    ) -> Optional[str]: ...
    async def list_community_games(self, community_id: str) -> List[Dict[str, Any]]: ...
    async def list_community_matches(self, community_id: str) -> List[Dict[str, Any]]: ...
    async def get_signup_player_ids_by_game(self, community_id: str) -> Dict[str, Set[str]]: ...
    async def get_teams_by_game(self, community_id: str) -> Dict[str, List[Dict[str, Any]]]: ...
    async def get_game(self, community_id: str, game_id: str) -> Optional[Dict[str, Any]]: ...
    async def get_game_teams_with_rosters(self, game_id: str) -> List[Dict[str, Any]]: ...
    async def get_game_action_logs(self, game_id: str) -> List[Dict[str, Any]]: ...
    async def get_matches_for_game_day(
        self,
        community_id: str,
        game_id: str,
        game_date: str,
    ) -> List[Dict[str, Any]]: ...


class ReportsService:
    def __init__(self, repo: ReportsRepositoryProtocol, bot: Any | None = None) -> None:
        self._repo = repo
        self._bot = bot

    @staticmethod
    def _is_finished_match(match: Dict[str, Any]) -> bool:
        status = str(match.get("match_status") or match.get("status") or "").strip().lower()
        return status in _FINISHED_MATCH_STATUSES

    @classmethod
    def _winner_team_id(cls, match: Dict[str, Any]) -> Optional[str]:
        if not cls._is_finished_match(match):
            return None
        score_a = _safe_int(match.get("team_a_score"), 0)
        score_b = _safe_int(match.get("team_b_score"), 0)
        if score_a > score_b:
            team_a = str(match.get("team_a_id") or "").strip()
            return team_a or None
        if score_b > score_a:
            team_b = str(match.get("team_b_id") or "").strip()
            return team_b or None
        return None

    async def resolve_community_player_id(
        self,
        community_id: str,
        tg_user_id: int,
    ) -> Optional[str]:
        return await self._repo.resolve_community_player_id(
            community_id=community_id.strip(),
            tg_user_id=tg_user_id,
        )

    async def get_game(self, community_id: str, game_id: str) -> Optional[Dict[str, Any]]:
        return await self._repo.get_game(
            community_id=community_id.strip(),
            game_id=game_id.strip(),
        )

    async def build_overview(
        self,
        community_id: str,
        user_player_id: Optional[str] = None,
    ) -> ReportsOverviewOut:
        clean_community_id = community_id.strip()
        clean_user_player_id = str(user_player_id).strip() if user_player_id else None

        games = await self._repo.list_community_games(clean_community_id)
        matches = await self._repo.list_community_matches(clean_community_id)
        signups_by_game = await self._repo.get_signup_player_ids_by_game(clean_community_id)
        teams_by_game = await self._repo.get_teams_by_game(clean_community_id)

        participated_game_ids: Set[str] = set()
        user_team_ids: Set[str] = set()

        for game in games:
            gid = str(game.get("id") or "").strip()
            if not gid:
                continue
            signed_ids = {
                str(pid).strip()
                for pid in (signups_by_game.get(gid) or set())
                if str(pid).strip()
            }
            in_team = False
            for team in teams_by_game.get(gid) or []:
                team_player_ids = {
                    str(pid).strip()
                    for pid in (team.get("player_ids") or [])
                    if str(pid).strip()
                }
                if clean_user_player_id and clean_user_player_id in team_player_ids:
                    in_team = True
                    tid = str(team.get("id") or "").strip()
                    if tid:
                        user_team_ids.add(tid)
            if clean_user_player_id and (clean_user_player_id in signed_ids or in_team):
                participated_game_ids.add(gid)

        game_by_id = {
            str(g.get("id") or "").strip(): g
            for g in games
            if str(g.get("id") or "").strip()
        }
        attended_dates: List[str] = []
        for gid in participated_game_ids:
            g_date = str(game_by_id.get(gid, {}).get("game_date") or "").strip()
            if g_date:
                attended_dates.append(g_date)

        wins = 0
        losses = 0
        decided_matches = 0
        for match in matches:
            gid = str(match.get("game_id") or "").strip()
            if gid not in participated_game_ids:
                continue
            winner = self._winner_team_id(match)
            if not winner:
                continue
            team_a = str(match.get("team_a_id") or "").strip()
            team_b = str(match.get("team_b_id") or "").strip()
            in_a = bool(team_a and team_a in user_team_ids)
            in_b = bool(team_b and team_b in user_team_ids)
            if in_a ^ in_b:
                decided_matches += 1
                if winner in user_team_ids:
                    wins += 1
                else:
                    losses += 1

        action_counts: Dict[str, int] = defaultdict(int)
        if clean_user_player_id:
            for gid in participated_game_ids:
                try:
                    logs = await self._repo.get_game_action_logs(gid)
                except Exception:
                    continue
                for log in logs:
                    if str(log.get("player_id") or "").strip() != clean_user_player_id:
                        continue
                    details = log.get("details") if isinstance(log.get("details"), dict) else {}
                    title = _normalize_name(
                        log.get("action_title") or details.get("action_title"),
                        "",
                    )
                    if title:
                        action_counts[title] += 1

        community_actions = [
            CommunityActionStatOut(title=title, count=count)
            for title, count in sorted(
                action_counts.items(),
                key=lambda kv: (-kv[1], kv[0].lower()),
            )
        ]

        games_count = len(participated_game_ids)
        total_games = len(games)
        win_rate = round((wins / decided_matches) * 100.0, 1) if decided_matches > 0 else 0.0
        last_visit_date = max(attended_dates) if attended_dates else None

        personal_stats = PersonalReportStatsOut(
            games_count=games_count,
            total_games=total_games,
            wins=wins,
            losses=losses,
            community_actions=community_actions,
            win_rate=win_rate,
            last_visit_date=last_visit_date,
        )

        game_summaries: List[ReportGameSummaryOut] = []
        for g in games:
            gid = str(g.get("id") or "").strip()
            if not gid:
                continue
            g_date = str(g.get("game_date") or "").strip()
            raw_status = g.get("status")
            clean_status = str(raw_status).strip().lower() if raw_status is not None else None
            game_summaries.append(
                ReportGameSummaryOut(
                    id=gid,
                    title=_normalize_name(g.get("title"), f"Игра {g_date}".strip() or "Игра"),
                    game_date=g_date,
                    start_time=g.get("start_time"),
                    end_time=g.get("end_time"),
                    status=clean_status,
                    participated=gid in participated_game_ids,
                )
            )

        return ReportsOverviewOut(
            personal_stats=personal_stats,
            games=game_summaries,
        )

    async def build_game_details(
        self,
        community_id: str,
        game_id: str,
        game: Dict[str, Any],
    ) -> GameReportDetailsOut:
        clean_community_id = community_id.strip()
        clean_game_id = game_id.strip()
        game_date = str(game.get("game_date") or "").strip()

        teams = await self._repo.get_game_teams_with_rosters(clean_game_id)
        action_logs = await self._repo.get_game_action_logs(clean_game_id)
        day_matches = await self._repo.get_matches_for_game_day(
            community_id=clean_community_id,
            game_id=clean_game_id,
            game_date=game_date,
        )

        team_map: Dict[str, Dict[str, Any]] = {
            str(t["id"]).strip(): t
            for t in teams
            if t.get("id") and str(t["id"]).strip()
        }
        player_to_team: Dict[str, Tuple[str, str]] = {}
        player_meta: Dict[str, Tuple[str, Optional[str]]] = {}

        for team in teams:
            tid = str(team.get("id") or "").strip()
            if not tid:
                continue
            tname = _normalize_name(team.get("name"), "Команда")
            for member in team.get("roster") or []:
                pid = str(member.get("id") or "").strip()
                if not pid:
                    continue
                player_to_team[pid] = (tid, tname)
                player_meta[pid] = (
                    _normalize_name(member.get("name"), "Игрок"),
                    _normalize_username(member.get("username")),
                )

        action_columns_set: Set[str] = set()
        player_breakdowns: Dict[str, Dict[str, int]] = defaultdict(lambda: defaultdict(int))
        player_points: Dict[str, float] = defaultdict(float)

        for log in action_logs:
            pid = str(log.get("player_id") or "").strip()
            if not pid:
                continue
            details = log.get("details") if isinstance(log.get("details"), dict) else {}
            action_title = _normalize_name(
                log.get("action_title") or details.get("action_title"),
                "Действие",
            )
            action_columns_set.add(action_title)
            player_breakdowns[pid][action_title] += 1
            player_points[pid] += _safe_float(log.get("points"), 0.0)

            if pid not in player_meta:
                player_meta[pid] = (
                    _normalize_name(log.get("player_name"), pid[:8]),
                    _normalize_username(log.get("username")),
                )
            if pid not in player_to_team:
                tid = str(log.get("team_id") or details.get("team_id") or "").strip()
                tname = _normalize_name(
                    details.get("team_name") or team_map.get(tid, {}).get("name"),
                    "—",
                )
                player_to_team[pid] = (tid, tname)

        action_columns = sorted(action_columns_set, key=str.lower)
        all_player_ids = list(dict.fromkeys([*player_meta.keys(), *player_breakdowns.keys()]))

        player_rows: List[PlayerMatchActionRowOut] = []
        for pid in all_player_ids:
            pname, username = player_meta.get(pid, ("Игрок", None))
            tid, tname = player_to_team.get(pid, ("", "—"))
            breakdown = {col: _safe_int(player_breakdowns[pid].get(col), 0) for col in action_columns}
            total_actions = sum(breakdown.values())
            raw_pts = _safe_float(player_points[pid], 0.0)
            formatted_pts: int | float = int(raw_pts) if raw_pts.is_integer() else round(raw_pts, 2)
            player_rows.append(
                PlayerMatchActionRowOut(
                    player_id=pid,
                    player_name=pname,
                    username=username,
                    team_id=tid,
                    team_name=tname,
                    action_breakdown=breakdown,
                    total_actions=total_actions,
                    points=formatted_pts,
                )
            )

        player_rows.sort(key=lambda r: (-r.total_actions, -float(r.points), r.player_name.lower()))

        stats_by_team: Dict[str, Dict[str, int]] = defaultdict(
            lambda: {
                "played": 0,
                "wins": 0,
                "losses": 0,
                "points_for": 0,
                "points_against": 0,
                "points": 0,
            }
        )

        for match in day_matches:
            if not self._is_finished_match(match):
                continue
            a_id = str(match.get("team_a_id") or "").strip()
            b_id = str(match.get("team_b_id") or "").strip()
            a_score = _safe_int(match.get("team_a_score"), 0)
            b_score = _safe_int(match.get("team_b_score"), 0)

            if a_id:
                stats_by_team[a_id]["played"] += 1
                stats_by_team[a_id]["points_for"] += a_score
                stats_by_team[a_id]["points_against"] += b_score
            if b_id:
                stats_by_team[b_id]["played"] += 1
                stats_by_team[b_id]["points_for"] += b_score
                stats_by_team[b_id]["points_against"] += a_score

            if a_score > b_score:
                if a_id:
                    stats_by_team[a_id]["wins"] += 1
                    stats_by_team[a_id]["points"] += 2
                if b_id:
                    stats_by_team[b_id]["losses"] += 1
                    stats_by_team[b_id]["points"] += 1
            elif b_score > a_score:
                if b_id:
                    stats_by_team[b_id]["wins"] += 1
                    stats_by_team[b_id]["points"] += 2
                if a_id:
                    stats_by_team[a_id]["losses"] += 1
                    stats_by_team[a_id]["points"] += 1

        standing_team_ids = [
            tid
            for tid in dict.fromkeys([*team_map.keys(), *stats_by_team.keys()])
            if tid
        ]
        standings_unsorted: List[Dict[str, Any]] = []

        for tid in standing_team_ids:
            t_info = team_map.get(tid, {})
            st = stats_by_team[tid]
            roster_members = [
                TeamRosterMemberOut(
                    id=str(m.get("id") or "").strip(),
                    name=_normalize_name(m.get("name"), "Игрок"),
                    username=_normalize_username(m.get("username")),
                )
                for m in (t_info.get("roster") or [])
                if m.get("id") and str(m.get("id")).strip()
            ]
            standings_unsorted.append(
                {
                    "team_id": tid,
                    "team_name": _normalize_name(t_info.get("name"), "Команда"),
                    "played": st["played"],
                    "wins": st["wins"],
                    "losses": st["losses"],
                    "points_for": st["points_for"],
                    "points_against": st["points_against"],
                    "points": st["points"],
                    "ball_diff": st["points_for"] - st["points_against"],
                    "roster": roster_members,
                }
            )

        standings_unsorted.sort(
            key=lambda item: (
                -item["points"],
                -item["wins"],
                -item["ball_diff"],
                item["team_name"].lower(),
            )
        )

        standings = [
            DayTeamStandingRowOut(
                team_id=row["team_id"],
                team_name=row["team_name"],
                rank=idx + 1,
                played=row["played"],
                wins=row["wins"],
                losses=row["losses"],
                points_for=row["points_for"],
                points_against=row["points_against"],
                points=row["points"],
                roster=row["roster"],
            )
            for idx, row in enumerate(standings_unsorted)
        ]

        return GameReportDetailsOut(
            game_id=str(game.get("id") or clean_game_id).strip(),
            game_title=_normalize_name(
                game.get("title"),
                f"Игра {game_date}".strip() or "Игра",
            ),
            game_date=game_date,
            action_columns=action_columns,
            player_rows=player_rows,
            standings=standings,
        )
