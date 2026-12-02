from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db


class MatchesRepo:
    async def list_teams(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(lambda: db.table("game_teams").select("*").eq("game_id", game_id).order("created_at").execute())
        return res.data or []

    async def create_team(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("game_teams").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def list_lineups(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute())
        return res.data or []

    async def set_lineup(self, game_id: str, player_id: str, team_id: str | None) -> dict[str, Any] | None:
        db = get_db()
        await db_exec(
            lambda: db.table("game_lineups").delete().eq("game_id", game_id).eq("player_id", player_id).execute()
        )
        if not team_id:
            return None
        row = {"game_id": game_id, "team_id": team_id, "player_id": player_id}
        res = await db_exec(lambda: db.table("game_lineups").insert(row).execute())
        return res.data[0] if res.data else row

    async def list_matches(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()
        )
        return res.data or []

    async def get_match(self, match_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("game_matches").select("*").eq("id", match_id).limit(1).execute())
        return res.data[0] if res.data else None

    async def create_match(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("game_matches").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def update_match(self, match_id: str, payload: dict[str, Any]) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("game_matches").update(payload).eq("id", match_id).execute())
        return res.data[0] if res.data else None

    async def create_substitution(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("match_substitutions").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def create_action_log(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("game_action_logs").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def get_last_action_log(self, game_id: str, match_id: str | None = None) -> dict[str, Any] | None:
        db = get_db()
        if match_id:
            res = await db_exec(
                lambda: db.table("game_action_logs")
                .select("*")
                .eq("game_id", game_id)
                .eq("match_id", match_id)
                .order("created_at", desc=True)
                .limit(1)
                .execute()
            )
        else:
            res = await db_exec(
                lambda: db.table("game_action_logs")
                .select("*")
                .eq("game_id", game_id)
                .order("created_at", desc=True)
                .limit(1)
                .execute()
            )
        return res.data[0] if res.data else None

    async def delete_action_log(self, log_id: str) -> None:
        db = get_db()
        await db_exec(lambda: db.table("game_action_logs").delete().eq("id", log_id).execute())