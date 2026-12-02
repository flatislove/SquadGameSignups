from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db


class ScoreboardRepo:
    async def list_devices(self, active_game_id: str | None = None) -> list[dict[str, Any]]:
        db = get_db()
        if active_game_id:
            res = await db_exec(
                lambda: db.table("scoreboards").select("*").eq("active_game_id", active_game_id).order("created_at").execute()
            )
        else:
            res = await db_exec(lambda: db.table("scoreboards").select("*").order("created_at").execute())
        return res.data or []

    async def get_device(self, scoreboard_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("scoreboards").select("*").eq("id", scoreboard_id).limit(1).execute())
        return res.data[0] if res.data else None

    async def create_device(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("scoreboards").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def update_device(self, scoreboard_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("scoreboards").update(patch).eq("id", scoreboard_id).execute())
        return res.data[0] if res.data else None