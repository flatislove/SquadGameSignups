from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db


class SignupsRepo:
    async def get_player_by_id(self, player_id: str) -> dict[str, Any] | None:
        cleaned_id = str(player_id or "").strip()
        if not cleaned_id:
            return None

        db = get_db()
        res = await db_exec(
            lambda: db.table("players")
            .select("*")
            .eq("id", cleaned_id)
            .limit(1)
            .execute()
        )
        rows = res.data or []
        return rows[0] if rows else None

    async def get_player_by_telegram_id(
        self,
        telegram_id: int,
        chat_id: int | None = None,
    ) -> dict[str, Any] | None:
        db = get_db()

        def _exec():
            q = db.table("players").select("*").eq("telegram_id", telegram_id)
            if chat_id is not None:
                q = q.eq("chat_id", chat_id)
            return q.limit(1).execute()

        try:
            res = await db_exec(_exec)
            rows = res.data or []
            if rows:
                return rows[0]
        except Exception:
            if chat_id is None:
                raise

        if chat_id is not None:
            def _fallback():
                return (
                    db.table("players")
                    .select("*")
                    .eq("telegram_id", telegram_id)
                    .limit(1)
                    .execute()
                )

            fb_res = await db_exec(_fallback)
            return fb_res.data[0] if fb_res.data else None

        return None

    async def create_player(
        self,
        telegram_id: int | None,
        name: str,
        telegram_username: str | None = None,
        chat_id: int | None = None,
        gender: str = "unknown",
    ) -> dict[str, Any]:
        db = get_db()
        base_payload: dict[str, Any] = {
            "name": name,
            "gender": gender or "unknown",
        }
        if telegram_id is not None:
            base_payload["telegram_id"] = telegram_id
        if telegram_username:
            base_payload["telegram_username"] = telegram_username

        payload_with_chat = dict(base_payload)
        if chat_id is not None:
            payload_with_chat["chat_id"] = chat_id

        try:
            res = await db_exec(lambda: db.table("players").insert(payload_with_chat).execute())
            if res.data:
                return res.data[0]
        except Exception:
            if chat_id is None:
                raise

        res = await db_exec(lambda: db.table("players").insert(base_payload).execute())
        return res.data[0] if res.data else {}

    async def get_game_with_venue(self, game_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(
            lambda: db.table("games")
            .select("*, venues(name, map_link)")
            .eq("id", game_id)
            .limit(1)
            .execute()
        )
        return res.data[0] if res.data else None

    async def get_game_signups(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()

        def _with_chat_id():
            return (
                db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, created_at, "
                    "players!inner(id, name, telegram_id, telegram_username, chat_id)"
                )
                .eq("game_id", game_id)
                .neq("signup_status", "cancelled")
                .order("created_at")
                .execute()
            )

        def _without_chat_id():
            return (
                db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, created_at, "
                    "players!inner(id, name, telegram_id, telegram_username)"
                )
                .eq("game_id", game_id)
                .neq("signup_status", "cancelled")
                .order("created_at")
                .execute()
            )

        try:
            res = await db_exec(_with_chat_id)
            return res.data or []
        except Exception:
            res = await db_exec(_without_chat_id)
            return res.data or []

    async def get_signup_record(self, game_id: str, player_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(
            lambda: db.table("signups")
            .select("id, game_id, player_id, signup_status, created_at")
            .eq("game_id", game_id)
            .eq("player_id", player_id)
            .limit(1)
            .execute()
        )
        return res.data[0] if res.data else None

    async def get_active_signup_by_telegram_id(
        self,
        game_id: str,
        telegram_id: int,
        chat_id: int | None = None,
    ) -> dict[str, Any] | None:
        db = get_db()

        def _exec():
            q = (
                db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, created_at, "
                    "players!inner(id, name, telegram_id, telegram_username, chat_id)"
                )
                .eq("game_id", game_id)
                .eq("players.telegram_id", telegram_id)
                .neq("signup_status", "cancelled")
            )
            if chat_id is not None:
                q = q.eq("players.chat_id", chat_id)
            return q.limit(1).execute()

        try:
            res = await db_exec(_exec)
            rows = res.data or []
            return rows[0] if rows else None
        except Exception:
            fallback_res = await db_exec(
                lambda: db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, created_at, "
                    "players!inner(id, name, telegram_id, telegram_username)"
                )
                .eq("game_id", game_id)
                .eq("players.telegram_id", telegram_id)
                .neq("signup_status", "cancelled")
                .limit(1)
                .execute()
            )
            return fallback_res.data[0] if fallback_res.data else None

    async def insert_signup(
        self,
        game_id: str,
        player_id: str,
        signup_status: str = "confirmed",
    ) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("signups")
            .insert(
                {
                    "game_id": game_id,
                    "player_id": player_id,
                    "signup_status": signup_status,
                }
            )
            .execute()
        )
        return res.data[0] if res.data else {}

    async def delete_signup(self, signup_id: str) -> None:
        db = get_db()
        await db_exec(lambda: db.table("signups").delete().eq("id", signup_id).execute())

    async def delete_signup_by_game_and_player(self, game_id: str, player_id: str) -> None:
        db = get_db()
        await db_exec(
            lambda: db.table("signups")
            .delete()
            .eq("game_id", game_id)
            .eq("player_id", player_id)
            .execute()
        )