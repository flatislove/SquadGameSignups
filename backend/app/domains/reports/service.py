from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, List, Optional, Protocol, Set, Tuple

from .schemas import (
    DayTeamStandingRowOut,
    GameReportDetailsOut,
    PersonalReportStatsOut,
    PlayerMatchActionRowOut,
    ReportGameSummaryOut,
    ReportsOverviewOut,
    TeamRosterMemberOut,
)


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
    def __init__(self, repo: ReportsRepositoryProtocol) -> None:
        self._repo = repo

    @staticmethod
    def _winner_team_id(match: Dict[str, Any]) -> Optional[str]:
        status = str(match.get("match_status") or match.get("status") or "").strip().lower()
        if status != "finished":
            return None
        score_a = int(match.get("team_a_score") or 0)
        score_b = int(match.get("team_b_score") or 0)
        if score_a > score_b:
            return str(match.get("team_a_id") or "")
        if score_b > score_a:
            return str(match.get("team_b_id") or "")
        return None

    async def resolve_community_player_id(
        self,
        community_id: str,
        tg_user_id: int,
    ) -> Optional[str]:
        return await self._repo.resolve_community_player_id(
            community_id=community_id,
            tg_user_id=tg_user_id,
        )

    async def get_game(self, community_id: str, game_id: str) -> Optional[Dict[str, Any]]:
        return await self._repo.get_game(community_id=community_id, game_id=game_id)

    async def build_overview(
        self,
        community_id: str,
        user_player_id: Optional[str] = None,
    ) -> ReportsOverviewOut:
        games = await self._repo.list_community_games(community_id)
        matches = await self._repo.list_community_matches(community_id)
        signups_by_game = await self._repo.get_signup_player_ids_by_game(community_id)
        teams_by_game = await self._repo.get_teams_by_game(community_id)

        participated_game_ids: Set[str] = set()
        user_team_ids: Set[str] = set()

        for game in games:
            gid = str(game.get("id") or "")
            if not gid:
                continue
            signed_ids = {str(pid) for pid in signups_by_game.get(gid, set())}
            in_team = False
            for team in teams_by_game.get(gid, []):
                team_player_ids = {str(pid) for pid in (team.get("player_ids") or [])}
                if user_player_id and user_player_id in team_player_ids:
                    in_team = True
                    tid = str(team.get("id") or "")
                    if tid:
                        user_team_ids.add(tid)
            if user_player_id and (user_player_id in signed_ids or in_team):
                participated_game_ids.add(gid)

        game_by_id = {str(g.get("id") or ""): g for g in games if g.get("id")}
        attended_dates: List[str] = []
        for gid in participated_game_ids:
            g_date = str(game_by_id.get(gid, {}).get("game_date") or "").strip()
            if g_date:
                attended_dates.append(g_date)

        wins = 0
        decided_matches = 0
        for match in matches:
            gid = str(match.get("game_id") or "")
            if gid not in participated_game_ids:
                continue
            winner = self._winner_team_id(match)
            if not winner:
                continue
            team_a = str(match.get("team_a_id") or "")
            team_b = str(match.get("team_b_id") or "")
            if team_a in user_team_ids or team_b in user_team_ids:
                decided_matches += 1
                if winner in user_team_ids:
                    wins += 1

        games_count = len(participated_game_ids)
        win_rate = round((wins / decided_matches) * 100.0, 1) if decided_matches > 0 else 0.0
        last_visit_date = max(attended_dates) if attended_dates else None

        game_summaries: List[ReportGameSummaryOut] = []
        for g in games:
            gid = str(g.get("id") or "")
            if not gid:
                continue
            g_date = str(g.get("game_date") or "")
            game_summaries.append(
                ReportGameSummaryOut(
                    id=gid,
                    title=str(g.get("title") or f"Игра {g_date}").strip(),
                    game_date=g_date,
                    start_time=g.get("start_time"),
                    end_time=g.get("end_time"),
                    status=g.get("status"),
                    participated=gid in participated_game_ids,
                )
            )

        return ReportsOverviewOut(
            personal_stats=PersonalReportStatsOut(
                games_count=games_count,
                win_rate=win_rate,
                last_visit_date=last_visit_date,
            ),
            games=game_summaries,
        )

    async def build_game_details(
        self,
        community_id: str,
        game_id: str,
        game: Dict[str, Any],
    ) -> GameReportDetailsOut:
        game_date = str(game.get("game_date") or "")
        teams = await self._repo.get_game_teams_with_rosters(game_id)
        action_logs = await self._repo.get_game_action_logs(game_id)
        day_matches = await self._repo.get_matches_for_game_day(
            community_id=community_id,
            game_id=game_id,
            game_date=game_date,
        )

        team_map: Dict[str, Dict[str, Any]] = {
            str(t["id"]): t for t in teams if t.get("id")
        }
        player_to_team: Dict[str, Tuple[str, str]] = {}
        player_meta: Dict[str, Tuple[str, Optional[str]]] = {}

        for team in teams:
            tid = str(team.get("id") or "")
            if not tid:
                continue
            tname = str(team.get("name") or "Команда")
            for member in team.get("roster") or []:
                pid = str(member.get("id") or "")
                if not pid:
                    continue
                player_to_team[pid] = (tid, tname)
                player_meta[pid] = (
                    str(member.get("name") or "Игрок"),
                    member.get("username"),
                )

        action_columns_set: Set[str] = set()
        player_breakdowns: Dict[str, Dict[str, int]] = defaultdict(lambda: defaultdict(int))
        player_points: Dict[str, int] = defaultdict(int)

        for log in action_logs:
            pid = str(log.get("player_id") or "")
            if not pid:
                continue
            details = log.get("details") if isinstance(log.get("details"), dict) else {}
            action_title = str(
                log.get("action_title")
                or details.get("action_title")
                or "Действие"
            ).strip()
            action_columns_set.add(action_title)
            player_breakdowns[pid][action_title] += 1
            player_points[pid] += int(log.get("points") or 0)

            if pid not in player_meta:
                player_meta[pid] = (
                    str(log.get("player_name") or pid[:8]),
                    log.get("username"),
                )
            if pid not in player_to_team:
                tid = str(log.get("team_id") or details.get("team_id") or "")
                tname = str(
                    details.get("team_name")
                    or team_map.get(tid, {}).get("name")
                    or "—"
                )
                player_to_team[pid] = (tid, tname)

        action_columns = sorted(action_columns_set)
        all_player_ids = list(dict.fromkeys([*player_meta.keys(), *player_breakdowns.keys()]))

        player_rows: List[PlayerMatchActionRowOut] = []
        for pid in all_player_ids:
            pname, username = player_meta.get(pid, ("Игрок", None))
            tid, tname = player_to_team.get(pid, ("", "—"))
            breakdown = {col: int(player_breakdowns[pid].get(col, 0)) for col in action_columns}
            total_actions = sum(breakdown.values())
            player_rows.append(
                PlayerMatchActionRowOut(
                    player_id=pid,
                    player_name=pname,
                    username=username,
                    team_id=tid,
                    team_name=tname,
                    action_breakdown=breakdown,
                    total_actions=total_actions,
                    points=player_points[pid],
                )
            )

        player_rows.sort(key=lambda r: (-r.total_actions, r.player_name.lower()))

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
            status = str(match.get("match_status") or match.get("status") or "").strip().lower()
            if status != "finished":
                continue
            a_id = str(match.get("team_a_id") or "")
            b_id = str(match.get("team_b_id") or "")
            a_score = int(match.get("team_a_score") or 0)
            b_score = int(match.get("team_b_score") or 0)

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
                    id=str(m.get("id") or ""),
                    name=str(m.get("name") or "Игрок"),
                    username=m.get("username"),
                )
                for m in (t_info.get("roster") or [])
                if m.get("id")
            ]
            standings_unsorted.append(
                {
                    "team_id": tid,
                    "team_name": str(t_info.get("name") or "Команда"),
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
            game_id=str(game.get("id") or game_id),
            game_title=str(game.get("title") or f"Игра {game_date}").strip(),
            game_date=game_date,
            action_columns=action_columns,
            player_rows=player_rows,
            standings=standings,
        )
