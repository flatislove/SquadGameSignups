from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Any

from backend.core.auth import CurrentUser
from backend.core.permissions import resolve_access_context
from backend.modules.reports.repo import ReportsRepo
from backend.modules.reports.schemas import GameReportResponse, PersonalReportResponse


def _parse_dt(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day)
    if isinstance(value, str) and value.strip():
        raw = value.strip().replace("Z", "+00:00")
        try:
            return datetime.fromisoformat(raw)
        except ValueError:
            try:
                d = date.fromisoformat(raw[:10])
                return datetime(d.year, d.month, d.day)
            except ValueError:
                return None
    return None


class ReportsService:
    """Формирует персональный отчёт и отчёт по игре в модуле reports."""

    def __init__(self, repo: ReportsRepo | None = None) -> None:
        self.repo = repo or ReportsRepo()

    async def get_personal_report(
        self,
        user: CurrentUser,
        chat_id: int | None = None,
    ) -> PersonalReportResponse:
        if chat_id is not None:
            await resolve_access_context(user, chat_id)

        players = await self.repo.get_players_by_telegram_id(user.id, chat_id=chat_id)
        if not players and chat_id is not None:
            # На случай если профиль игрока создан без привязки chat_id
            players = await self.repo.get_players_by_telegram_id(user.id, chat_id=None)

        player_ids = [str(p["id"]) for p in players if p.get("id") is not None]
        if not player_ids:
            return PersonalReportResponse(
                chat_id=chat_id,
                user_id=user.id,
                visits_count=0,
                win_rate=None,
                last_visit_date=None,
            )

        signups = await self.repo.get_confirmed_signups_with_games(player_ids, chat_id=chat_id)
        ratings = await self.repo.get_player_ratings(player_ids, chat_id=chat_id)

        visited_game_ids: set[str] = set()
        latest_dt: datetime | None = None
        latest_str: str | None = None

        for row in signups:
            gid = row.get("game_id")
            if gid is not None:
                visited_game_ids.add(str(gid))
            game = row.get("games") if isinstance(row.get("games"), dict) else {}
            candidate_raw = game.get("date") or game.get("finished_at") or row.get("created_at")
            dt = _parse_dt(candidate_raw)
            if dt is not None and (latest_dt is None or dt > latest_dt):
                latest_dt = dt
                latest_str = str(game.get("date") or candidate_raw)

        for r in ratings:
            dt = _parse_dt(r.get("last_played_at"))
            if dt is not None and (latest_dt is None or dt > latest_dt):
                latest_dt = dt
                latest_str = str(r.get("last_played_at"))

        total_games_rated = sum(int(r.get("games_played") or 0) for r in ratings)
        total_wins_rated = sum(int(r.get("wins") or 0) for r in ratings)

        win_rate: float | None = None
        if total_games_rated > 0:
            win_rate = round((total_wins_rated / total_games_rated) * 100, 1)
        elif visited_game_ids:
            # Резервный расчёт винрейта по завершённым матчам, если games_played ещё не заполнен
            lineups = await self.repo.get_lineups_for_players(player_ids, list(visited_game_ids))
            player_teams_by_game: dict[str, set[str]] = defaultdict(set)
            for l in lineups:
                if l.get("game_id") and l.get("team_id"):
                    player_teams_by_game[str(l["game_id"])].add(str(l["team_id"]))

            matches = await self.repo.get_matches_for_games(list(visited_game_ids))
            finished_matches = 0
            won_matches = 0
            for m in matches:
                if m.get("match_status") != "finished":
                    continue
                gid = str(m.get("game_id"))
                my_teams = player_teams_by_game.get(gid)
                if not my_teams:
                    continue
                ta = str(m.get("team_a_id"))
                tb = str(m.get("team_b_id"))
                sa = int(m.get("team_a_score") or 0)
                sb = int(m.get("team_b_score") or 0)
                if ta not in my_teams and tb not in my_teams:
                    continue
                finished_matches += 1
                if (ta in my_teams and sa > sb) or (tb in my_teams and sb > sa):
                    won_matches += 1

            if finished_matches > 0:
                win_rate = round((won_matches / finished_matches) * 100, 1)

        visits_count = len(visited_game_ids) if visited_game_ids else total_games_rated

        return PersonalReportResponse(
            chat_id=chat_id,
            user_id=user.id,
            visits_count=visits_count,
            win_rate=win_rate,
            last_visit_date=latest_str,
        )

    async def get_game_report(
        self,
        game_id: str,
        user: CurrentUser,
        chat_id: int | None = None,
    ) -> GameReportResponse:
        if chat_id is not None:
            await resolve_access_context(user, chat_id)

        game = await self.repo.get_game(game_id)
        resolved_chat_id = chat_id if chat_id is not None else (game.get("chat_id") if game else None)

        teams_rows = await self.repo.get_game_teams(game_id)
        lineups_rows = await self.repo.get_game_lineups(game_id)
        matches_rows = await self.repo.get_game_matches(game_id)
        logs_rows = await self.repo.get_game_action_logs(game_id)

        # Команда каждого игрока в рамках этой игры
        player_team_map: dict[str, str] = {}
        team_name_map: dict[str, str] = {}
        team_stats: dict[str, dict[str, Any]] = {}

        for t in teams_rows:
            tid = str(t["id"])
            tname = str(t.get("name") or "")
            team_name_map[tid] = tname
            team_stats[tid] = {
                "id": tid,
                "name": tname,
                "wins": 0,
                "losses": 0,
                "draws": 0,
                "points_for": 0,
                "points_against": 0,
                "score": 0,
                "place": None,
            }

        for l in lineups_rows:
            if l.get("player_id") and l.get("team_id"):
                player_team_map[str(l["player_id"])] = str(l["team_id"])

        for m in matches_rows:
            ta = str(m.get("team_a_id") or "")
            tb = str(m.get("team_b_id") or "")
            sa = int(m.get("team_a_score") or 0)
            sb = int(m.get("team_b_score") or 0)

            if ta in team_stats:
                team_stats[ta]["points_for"] += sa
                team_stats[ta]["points_against"] += sb
            if tb in team_stats:
                team_stats[tb]["points_for"] += sb
                team_stats[tb]["points_against"] += sa

            if m.get("match_status") == "finished":
                if sa > sb:
                    if ta in team_stats:
                        team_stats[ta]["wins"] += 1
                    if tb in team_stats:
                        team_stats[tb]["losses"] += 1
                elif sb > sa:
                    if tb in team_stats:
                        team_stats[tb]["wins"] += 1
                    if ta in team_stats:
                        team_stats[ta]["losses"] += 1
                else:
                    if ta in team_stats:
                        team_stats[ta]["draws"] += 1
                    if tb in team_stats:
                        team_stats[tb]["draws"] += 1

        # Формируем читаемый score и сортируем команды по победам и разнице очков
        ordered_teams = sorted(
            team_stats.values(),
            key=lambda item: (
                item["wins"],
                item["points_for"] - item["points_against"],
                item["points_for"],
            ),
            reverse=True,
        )
        for idx, item in enumerate(ordered_teams, start=1):
            item["place"] = idx
            item["score"] = f"{item['wins']}В – {item['losses']}П ({item['points_for']}:{item['points_against']})"

        # Активности игроков из game_action_logs
        activities: list[dict[str, Any]] = []
        for log in logs_rows:
            pid = str(log["player_id"]) if log.get("player_id") is not None else None
            tid = player_team_map.get(pid) if pid else None
            player_obj = log.get("players") if isinstance(log.get("players"), dict) else {}
            action_obj = (
                log.get("community_actions") if isinstance(log.get("community_actions"), dict) else {}
            )
            details = log.get("details") if isinstance(log.get("details"), dict) else {}

            raw_val = details.get("value")
            if raw_val is None:
                raw_val = action_obj.get("points")
            val = raw_val if raw_val is not None else 1

            activities.append(
                {
                    "id": str(log.get("id")),
                    "player_id": pid,
                    "player_name": player_obj.get("name") or "Игрок",
                    "activity_name": action_obj.get("title") or "Действие",
                    "team_id": tid,
                    "team_name": team_name_map.get(tid, "—") if tid else "—",
                    "value": val,
                    "created_at": log.get("created_at"),
                }
            )

        venue_obj = game.get("venues") if game and isinstance(game.get("venues"), dict) else {}
        game_date = game.get("date") if game else None
        venue_name = venue_obj.get("name")
        title = (
            f"Игра от {game_date}" + (f" · {venue_name}" if venue_name else "")
            if game_date
            else None
        )

        return GameReportResponse(
            game_id=game_id,
            chat_id=resolved_chat_id,
            title=title,
            teams=ordered_teams,
            players=[],
            activities=activities,
            matches=matches_rows,
            summary={
                "matches_count": len(matches_rows),
                "teams_count": len(ordered_teams),
                "activities_count": len(activities),
            },
        )