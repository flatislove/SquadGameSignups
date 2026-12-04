from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from backend.core.db import db_exec, get_db


class RatingService:
    """Пересчёт рейтинга игроков, учёт замен и сохранение снимков игрового дня."""

    async def get_match_substitutions(self, match_id: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("match_substitutions")
            .select("*")
            .eq("match_id", match_id)
            .order("created_at")
            .execute()
        )
        return res.data or []

    async def get_action_points_by_player(self, game_id: str) -> dict[str, float]:
        db = get_db()
        logs_res = await db_exec(
            lambda: db.table("game_action_logs")
            .select("player_id, action_id")
            .eq("game_id", game_id)
            .execute()
        )
        actions_res = await db_exec(
            lambda: db.table("community_actions").select("id, points").execute()
        )
        points_map = {
            str(a["id"]): float(a.get("points") or 0.0)
            for a in (actions_res.data or [])
            if a.get("id") is not None
        }
        totals: dict[str, float] = {}
        for row in logs_res.data or []:
            pid = str(row.get("player_id") or "").strip()
            aid = str(row.get("action_id") or "").strip()
            if not pid or aid not in points_map:
                continue
            totals[pid] = round(totals.get(pid, 0.0) + points_map[aid], 4)
        return totals

    def resolve_effective_team_players(
        self,
        base_player_ids: list[str],
        substitutions: list[dict[str, Any]],
        team_id: str,
    ) -> list[str]:
        """Возвращает игроков команды с учётом замен и поля credit_player_id."""
        active = list(dict.fromkeys(str(pid) for pid in base_player_ids if pid))
        for sub in substitutions:
            if str(sub.get("team_id") or "") != str(team_id):
                continue
            out_id = str(sub.get("outgoing_player_id") or "")
            in_id = str(sub.get("incoming_player_id") or "")
            credit_id = str(sub.get("credit_player_id") or "") or (
                in_id if bool(sub.get("played_full_set")) else out_id
            )
            if out_id in active:
                idx = active.index(out_id)
                active[idx] = credit_id
            elif credit_id and credit_id not in active:
                active.append(credit_id)
        return active

    async def recalculate_match(self, match: dict[str, Any], chat_id: int) -> dict[str, Any]:
        """Обновляет player_ratings по завершённому матчу и сохраняет снимок в game_matches."""
        if bool(match.get("rating_recalculated")):
            return match

        match_id = str(match["id"])
        game_id = str(match["game_id"])
        team_a_id = str(match["team_a_id"])
        team_b_id = str(match["team_b_id"])
        score_a = int(match.get("team_a_score") or 0)
        score_b = int(match.get("team_b_score") or 0)

        db = get_db()
        lineups_res = await db_exec(
            lambda: db.table("game_lineups")
            .select("team_id, player_id")
            .eq("game_id", game_id)
            .execute()
        )
        subs = await self.get_match_substitutions(match_id)

        team_a_base = [
            str(r["player_id"]) for r in (lineups_res.data or []) if str(r.get("team_id")) == team_a_id
        ]
        team_b_base = [
            str(r["player_id"]) for r in (lineups_res.data or []) if str(r.get("team_id")) == team_b_id
        ]

        team_a_players = self.resolve_effective_team_players(team_a_base, subs, team_a_id)
        team_b_players = self.resolve_effective_team_players(team_b_base, subs, team_b_id)
        all_pids = list(dict.fromkeys(team_a_players + team_b_players))

        a_won = score_a > score_b
        b_won = score_b > score_a
        is_draw = score_a == score_b

        existing_by_pid: dict[str, dict[str, Any]] = {}
        if all_pids:
            existing_res = await db_exec(
                lambda: db.table("player_ratings")
                .select("*")
                .eq("chat_id", chat_id)
                .in_("player_id", all_pids)
                .execute()
            )
            existing_by_pid = {str(r["player_id"]): r for r in (existing_res.data or [])}

        now_iso = datetime.now(timezone.utc).isoformat()
        snapshot_entries: list[dict[str, Any]] = []

        for pid in all_pids:
            in_a = pid in team_a_players
            won = (in_a and a_won) or ((not in_a) and b_won)
            lost = (in_a and b_won) or ((not in_a) and a_won)
            delta_mu = 1.0 if won else (-1.0 if lost else 0.0)

            cur = existing_by_pid.get(pid)
            prev_mu = float(cur.get("mu") if cur and cur.get("mu") is not None else 25.0)
            prev_sigma = float(cur.get("sigma") if cur and cur.get("sigma") is not None else 8.333333333333334)
            next_mu = round(prev_mu + delta_mu, 6)
            next_sigma = max(1.0, round(prev_sigma * 0.99, 6))
            next_games = int(cur.get("games_played") or 0) + 1
            next_wins = int(cur.get("wins") or 0) + (1 if won else 0)
            next_draws = int(cur.get("draws") or 0) + (1 if is_draw else 0)
            next_losses = int(cur.get("losses") or 0) + (1 if lost else 0)

            row_payload = {
                "chat_id": chat_id,
                "player_id": pid,
                "mu": next_mu,
                "sigma": next_sigma,
                "games_played": next_games,
                "wins": next_wins,
                "draws": next_draws,
                "losses": next_losses,
                "last_played_at": now_iso,
            }
            await db_exec(
                lambda payload=row_payload: db.table("player_ratings")
                .upsert(payload, on_conflict="chat_id,player_id")
                .execute()
            )
            snapshot_entries.append(
                {
                    "player_id": pid,
                    "team_id": team_a_id if in_a else team_b_id,
                    "mu_before": prev_mu,
                    "mu_after": next_mu,
                    "delta_mu": delta_mu,
                }
            )

        snapshot = {"match_id": match_id, "recalculated_at": now_iso, "players": snapshot_entries}
        upd_res = await db_exec(
            lambda: db.table("game_matches")
            .update({"rating_recalculated": True, "rating_snapshot": snapshot})
            .eq("id", match_id)
            .execute()
        )
        return (
            upd_res.data[0]
            if upd_res.data
            else {**match, "rating_recalculated": True, "rating_snapshot": snapshot}
        )

    async def save_game_day_snapshot(self, game_id: str, chat_id: int) -> None:
        """Сохраняет итоговые рейтинги игроков за игровой день в game_day_rating_snapshots и games."""
        db = get_db()
        ratings_res = await db_exec(
            lambda: db.table("player_ratings").select("*").eq("chat_id", chat_id).execute()
        )
        rows = ratings_res.data or []
        game_snap_players: dict[str, Any] = {}

        for r in rows:
            pid = str(r["player_id"])
            snap_row = {
                "game_id": game_id,
                "chat_id": chat_id,
                "player_id": pid,
                "mu": float(r.get("mu") or 25.0),
                "sigma": float(r.get("sigma") or 8.333333333333334),
                "games_played": int(r.get("games_played") or 0),
                "wins": int(r.get("wins") or 0),
                "player_rating_row": r,
            }
            await db_exec(
                lambda payload=snap_row: db.table("game_day_rating_snapshots")
                .upsert(payload, on_conflict="game_id,player_id")
                .execute()
            )
            game_snap_players[pid] = {
                "mu": snap_row["mu"],
                "sigma": snap_row["sigma"],
                "games_played": snap_row["games_played"],
                "wins": snap_row["wins"],
            }

        await db_exec(
            lambda: db.table("games")
            .update({"rating_recalculated": True, "rating_snapshot": {"players": game_snap_players}})
            .eq("id", game_id)
            .execute()
        )