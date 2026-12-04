from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db


class ReportsRepo:
    async def get_players_by_telegram_id(
        self,
        telegram_id: int,
        chat_id: int | None = None,
    ) -> list[dict[str, Any]]:
        db = get_db()

        def _exec():
            q = db.table("players").select("*").eq("telegram_id", telegram_id)
            if chat_id is not None:
                q = q.eq("chat_id", chat_id)
            return q.execute()

        res = await db_exec(_exec)
        return res.data or []

    async def get_player_ratings(
        self,
        player_ids: list[str],
        chat_id: int | None = None,
    ) -> list[dict[str, Any]]:
        if not player_ids:
            return []
        db = get_db()

        def _exec():
            q = db.table("player_ratings").select("*").in_("player_id", player_ids)
            if chat_id is not None:
                q = q.eq("chat_id", chat_id)
            return q.execute()

        res = await db_exec(_exec)
        return res.data or []

    async def get_confirmed_signups_with_games(
        self,
        player_ids: list[str],
        chat_id: int | None = None,
    ) -> list[dict[str, Any]]:
        if not player_ids:
            return []
        db = get_db()

        def _exec():
            return (
                db.table("signups")
                .select("id, game_id, player_id, signup_status, created_at, games(id, chat_id, date, status, finished_at)")
                .in_("player_id", player_ids)
                .eq("signup_status", "confirmed")
                .execute()
            )

        res = await db_exec(_exec)
        rows = res.data or []
        if chat_id is None:
            return rows

        filtered: list[dict[str, Any]] = []
        for row in rows:
            game = row.get("games")
            if isinstance(game, dict) and game.get("chat_id") == chat_id:
                filtered.append(row)
        return filtered

    async def get_lineups_for_players(
        self,
        player_ids: list[str],
        game_ids: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        if not player_ids:
            return []
        db = get_db()

        def _exec():
            q = db.table("game_lineups").select("id, game_id, team_id, player_id").in_("player_id", player_ids)
            if game_ids:
                q = q.in_("game_id", game_ids)
            return q.execute()

        res = await db_exec(_exec)
        return res.data or []

    async def get_game(self, game_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(
            lambda: db.table("games").select("*, venues(name, map_link)").eq("id", game_id).limit(1).execute()
        )
        return res.data[0] if res.data else None

    async def get_game_teams(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("game_teams").select("*").eq("game_id", game_id).order("created_at").execute()
        )
        return res.data or []

    async def get_game_lineups(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("game_lineups").select("*, players(id, name, telegram_username)").eq("game_id", game_id).execute()
        )
        return res.data or []

    async def get_game_matches(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("game_matches")
            .select("*")
            .eq("game_id", game_id)
            .order("match_order")
            .order("created_at")
            .execute()
        )
        return res.data or []

    async def get_matches_for_games(self, game_ids: list[str]) -> list[dict[str, Any]]:
        if not game_ids:
            return []
        db = get_db()
        res = await db_exec(
            lambda: db.table("game_matches").select("*").in_("game_id", game_ids).execute()
        )
        return res.data or []

    async def get_game_action_logs(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("game_action_logs")
            .select("*, players(id, name), community_actions(id, title, points)")
            .eq("game_id", game_id)
            .order("created_at", desc=True)
            .execute()
        )
        return res.data or []