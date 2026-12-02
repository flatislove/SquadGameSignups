from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db


class AnnouncementsRepo:
    async def get_by_game_id(self, game_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(
            lambda: db.table("announcements").select("*").eq("game_id", game_id).limit(1).execute()
        )
        return res.data[0] if res.data else None

    async def upsert(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("announcements").upsert(payload, on_conflict="game_id").execute()
        )
        return res.data[0] if res.data else payload

    async def list_due_scheduled(self, now_iso: str) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("announcements")
            .select("*")
            .eq("status", "scheduled")
            .lte("publish_at", now_iso)
            .order("publish_at")
            .execute()
        )
        return res.data or []