from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db


class GamesRepo:
    async def get_game(self, game_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("games").select("*").eq("id", game_id).limit(1).execute())
        return res.data[0] if res.data else None

    async def list_games(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        db = get_db()
        if chat_id is not None:
            res = await db_exec(
                lambda: db.table("games")
                .select("*")
                .eq("chat_id", chat_id)
                .order("date", desc=True)
                .order("created_at", desc=True)
                .execute()
            )
        else:
            res = await db_exec(
                lambda: db.table("games").select("*").order("date", desc=True).order("created_at", desc=True).execute()
            )
        return res.data or []

    async def create_game(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("games").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def list_signups(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(lambda: db.table("signups").select("*").eq("game_id", game_id).order("created_at").execute())
        return res.data or []

    async def upsert_signup(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("signups").upsert(payload, on_conflict="game_id,player_id").execute()
        )
        return res.data[0] if res.data else payload