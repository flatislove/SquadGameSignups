from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db


class PaymentsRepo:
    async def get_deposit(self, chat_id: int, player_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(
            lambda: db.table("player_group_deposits")
            .select("*")
            .eq("chat_id", chat_id)
            .eq("player_id", player_id)
            .limit(1)
            .execute()
        )
        return res.data[0] if res.data else None

    async def upsert_deposit(self, chat_id: int, player_id: str, balance: float) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("player_group_deposits")
            .upsert({"chat_id": chat_id, "player_id": player_id, "balance": balance}, on_conflict="chat_id,player_id")
            .execute()
        )
        return res.data[0] if res.data else {"chat_id": chat_id, "player_id": player_id, "balance": balance}

    async def create_transaction(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("deposit_transactions").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def list_transactions(self, chat_id: int, player_id: str | None = None) -> list[dict[str, Any]]:
        db = get_db()
        if player_id:
            res = await db_exec(
                lambda: db.table("deposit_transactions")
                .select("*")
                .eq("chat_id", chat_id)
                .eq("player_id", player_id)
                .order("created_at", desc=True)
                .execute()
            )
        else:
            res = await db_exec(
                lambda: db.table("deposit_transactions")
                .select("*")
                .eq("chat_id", chat_id)
                .order("created_at", desc=True)
                .execute()
            )
        return res.data or []