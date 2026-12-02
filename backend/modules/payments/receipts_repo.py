from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db


class ReceiptsRepo:
    async def get_by_number(self, chat_id: int, receipt_number: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(
            lambda: db.table("receipt_verifications")
            .select("*")
            .eq("chat_id", chat_id)
            .eq("receipt_number", receipt_number)
            .limit(1)
            .execute()
        )
        return res.data[0] if res.data else None

    async def create(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("receipt_verifications").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def list_by_chat(self, chat_id: int, player_id: str | None = None) -> list[dict[str, Any]]:
        db = get_db()
        if player_id:
            res = await db_exec(
                lambda: db.table("receipt_verifications")
                .select("*")
                .eq("chat_id", chat_id)
                .eq("player_id", player_id)
                .order("created_at", desc=True)
                .execute()
            )
        else:
            res = await db_exec(
                lambda: db.table("receipt_verifications")
                .select("*")
                .eq("chat_id", chat_id)
                .order("created_at", desc=True)
                .execute()
            )
        return res.data or []