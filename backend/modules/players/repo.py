from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db


class PlayersRepo:
    async def list_players(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        db = get_db()
        if chat_id is not None:
            res = await db_exec(lambda: db.table("players").select("*").eq("chat_id", chat_id).order("name").execute())
        else:
            res = await db_exec(lambda: db.table("players").select("*").order("name").execute())
        return res.data or []

    async def get_player(self, player_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("players").select("*").eq("id", player_id).limit(1).execute())
        return res.data[0] if res.data else None

    async def create_player(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("players").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def update_player(
        self,
        player_id: str,
        payload: dict[str, Any],
        chat_id: int | None = None,
    ) -> dict[str, Any] | None:
        db = get_db()

        def _exec():
            q = db.table("players").update(payload).eq("id", player_id)
            if chat_id is not None:
                q = q.eq("chat_id", chat_id)
            return q.execute()

        res = await db_exec(_exec)
        if res.data:
            return res.data[0]
        return await self.get_player(player_id)

    async def delete_player(
        self,
        player_id: str,
        chat_id: int | None = None,
    ) -> bool:
        db = get_db()
        existing = await self.get_player(player_id)
        if existing is None:
            return False

        target_chat_id = chat_id if chat_id is not None else existing.get("chat_id")

        def _exec():
            q = db.table("players").delete().eq("id", player_id)
            if target_chat_id is not None:
                q = q.eq("chat_id", target_chat_id)
            return q.execute()

        await db_exec(_exec)
        return True

    async def list_ratings(self, chat_id: int) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("player_ratings").select("*").eq("chat_id", chat_id).order("mu", desc=True).execute()
        )
        return res.data or []