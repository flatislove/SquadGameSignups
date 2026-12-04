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

    async def ensure_match_teams(self, game_id: str, name_a: str, name_b: str) -> tuple[str, str]:
        db = get_db()
        res = await db_exec(lambda: db.table("game_teams").select("*").eq("game_id", game_id).execute())
        existing = res.data or []
        by_name = {str(t.get("name") or "").strip().lower(): t for t in existing}

        async def get_or_create(team_name: str, fallback: str) -> str:
            clean = (team_name or fallback).strip() or fallback
            key = clean.lower()
            if key in by_name:
                return str(by_name[key]["id"])
            ins = await db_exec(
                lambda: db.table("game_teams").insert({"game_id": game_id, "name": clean}).execute()
            )
            row = ins.data[0]
            by_name[key] = row
            return str(row["id"])

        id_a = await get_or_create(name_a, "Команда А")
        id_b = await get_or_create(name_b, "Команда Б")
        if id_a == id_b:
            id_b = await get_or_create(f"{name_b} 2", "Команда Б")
        return id_a, id_b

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

    async def delete_match(self, match_id: str) -> bool:
        db = get_db()
        res = await db_exec(lambda: db.table("game_matches").delete().eq("id", match_id).execute())
        return bool(res.data)

    async def create_substitution(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("match_substitutions").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def ensure_community_action(self, chat_id: int | None, title: str, points: float) -> str:
        db = get_db()
        clean_title = (title or "").strip() or "Активность"
        if chat_id is not None:
            res = await db_exec(
                lambda: db.table("community_actions")
                .select("*")
                .eq("chat_id", chat_id)
                .eq("title", clean_title)
                .limit(1)
                .execute()
            )
        else:
            res = await db_exec(
                lambda: db.table("community_actions").select("*").eq("title", clean_title).limit(1).execute()
            )
        if res.data:
            return str(res.data[0]["id"])

        ins = await db_exec(
            lambda: db.table("community_actions")
            .insert({"chat_id": chat_id, "title": clean_title, "points": float(points)})
            .execute()
        )
        return str(ins.data[0]["id"])

    async def resolve_player_id(self, chat_id: int | None, player_name: str) -> str | None:
        clean = (player_name or "").strip().lstrip("@")
        if not clean:
            return None
        db = get_db()
        if chat_id is not None:
            res = await db_exec(
                lambda: db.table("players").select("id,name,telegram_username").eq("chat_id", chat_id).execute()
            )
        else:
            res = await db_exec(lambda: db.table("players").select("id,name,telegram_username").execute())

        low = clean.lower()
        for row in res.data or []:
            name = str(row.get("name") or "").strip().lower()
            uname = str(row.get("telegram_username") or "").strip().lstrip("@").lower()
            if name == low or (uname and uname == low):
                return str(row["id"])
        return None

    async def create_action_log(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("game_action_logs").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def get_action_log(self, log_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("game_action_logs").select("*").eq("id", log_id).limit(1).execute())
        return res.data[0] if res.data else None

    async def update_action_log(self, log_id: str, payload: dict[str, Any]) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("game_action_logs").update(payload).eq("id", log_id).execute())
        return res.data[0] if res.data else None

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