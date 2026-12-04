from __future__ import annotations

from typing import Any

from backend.core.db import db_exec, get_db, parse_int_or_none

__all__ = ["GamesRepo", "AnnouncementsRepo"]

ACTIVE_SIGNUP_STATUSES = {"confirmed", "reserve"}


def _normalize_signup_row(row: dict[str, Any]) -> dict[str, Any]:
    item = dict(row)
    player_obj = item.get("players")
    if isinstance(player_obj, dict):
        if player_obj.get("telegram_id") is not None and item.get("telegram_id") is None:
            item["telegram_id"] = player_obj.get("telegram_id")
        if player_obj.get("chat_id") is not None and item.get("chat_id") is None:
            item["chat_id"] = player_obj.get("chat_id")
    return item


class GamesRepo:
    async def get_game(self, game_id: str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("games").select("*").eq("id", game_id).limit(1).execute())
        game = res.data[0] if res.data else None
        if not game:
            return None
        enriched = await self._attach_signups([game])
        return enriched[0]

    async def _attach_signups(self, games: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not games:
            return []

        game_ids = [str(g["id"]) for g in games if g.get("id") is not None]
        if not game_ids:
            return games

        db = get_db()

        def _query_with_chat():
            return (
                db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, payment_status, created_at, "
                    "players(id, name, telegram_id, telegram_username, chat_id)"
                )
                .in_("game_id", game_ids)
                .order("created_at")
                .execute()
            )

        def _query_without_chat():
            return (
                db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, payment_status, created_at, "
                    "players(id, name, telegram_id, telegram_username)"
                )
                .in_("game_id", game_ids)
                .order("created_at")
                .execute()
            )

        try:
            res = await db_exec(_query_with_chat)
        except Exception:
            res = await db_exec(_query_without_chat)

        all_signups = [_normalize_signup_row(r) for r in (res.data or []) if isinstance(r, dict)]

        by_game: dict[str, list[dict[str, Any]]] = {gid: [] for gid in game_ids}
        for row in all_signups:
            gid = str(row.get("game_id") or "")
            if gid not in by_game:
                continue
            status_val = str(row.get("signup_status") or "confirmed").strip().lower()
            if status_val == "cancelled" or (
                ACTIVE_SIGNUP_STATUSES and status_val not in ACTIVE_SIGNUP_STATUSES
            ):
                continue
            by_game[gid].append(row)

        enriched: list[dict[str, Any]] = []
        for game in games:
            gid = str(game.get("id") or "")
            game_chat_id = parse_int_or_none(game.get("chat_id"))
            active_rows = [
                r
                for r in by_game.get(gid, [])
                if game_chat_id is None
                or parse_int_or_none(r.get("chat_id")) is None
                or parse_int_or_none(r.get("chat_id")) == game_chat_id
            ]
            count = len(active_rows)
            item = dict(game)
            item["signups"] = active_rows
            item["signed_up_count"] = count
            item["signups_count"] = count
            enriched.append(item)

        return enriched

    async def list_games(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        db = get_db()

        if chat_id is not None:
            direct_res = await db_exec(
                lambda: db.table("games")
                .select("*")
                .eq("chat_id", chat_id)
                .order("date", desc=True)
                .order("created_at", desc=True)
                .execute()
            )
            games_map: dict[str, dict[str, Any]] = {}
            for row in direct_res.data or []:
                if row.get("id") is not None:
                    games_map[str(row["id"])] = row

            ann_res = await db_exec(
                lambda: db.table("announcements")
                .select("game_id, status, target_chat_ids")
                .contains("target_chat_ids", [chat_id])
                .neq("status", "cancelled")
                .execute()
            )
            extra_game_ids = [
                str(a["game_id"])
                for a in (ann_res.data or [])
                if a.get("game_id") is not None and str(a["game_id"]) not in games_map
            ]
            if extra_game_ids:
                extra_res = await db_exec(
                    lambda: db.table("games")
                    .select("*")
                    .in_("id", extra_game_ids)
                    .order("date", desc=True)
                    .order("created_at", desc=True)
                    .execute()
                )
                for row in extra_res.data or []:
                    if row.get("id") is not None:
                        games_map[str(row["id"])] = row

            games = list(games_map.values())
            games.sort(
                key=lambda g: (
                    str(g.get("date") or ""),
                    str(g.get("created_at") or ""),
                ),
                reverse=True,
            )
        else:
            res = await db_exec(
                lambda: db.table("games")
                .select("*")
                .order("date", desc=True)
                .order("created_at", desc=True)
                .execute()
            )
            games = res.data or []

        return await self._attach_signups(games)

    async def create_game(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("games").insert(payload).execute())
        created = res.data[0] if res.data else payload
        if created.get("id") is not None:
            enriched = await self._attach_signups([created])
            return enriched[0]
        return created

    async def update_game(self, game_id: str, payload: dict[str, Any]) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("games").update(payload).eq("id", game_id).execute())
        game = res.data[0] if res.data else await self.get_game(game_id)
        if not game:
            return None
        enriched = await self._attach_signups([game])
        return enriched[0]

    async def delete_game(self, game_id: str) -> bool:
        db = get_db()
        res = await db_exec(lambda: db.table("games").delete().eq("id", game_id).execute())
        return bool(res.data)

    async def list_signups(self, game_id: str) -> list[dict[str, Any]]:
        db = get_db()

        def _query_with_chat():
            return (
                db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, payment_status, created_at, "
                    "players(id, name, telegram_id, telegram_username, chat_id)"
                )
                .eq("game_id", game_id)
                .order("created_at")
                .execute()
            )

        def _query_without_chat():
            return (
                db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, payment_status, created_at, "
                    "players(id, name, telegram_id, telegram_username)"
                )
                .eq("game_id", game_id)
                .order("created_at")
                .execute()
            )

        try:
            res = await db_exec(_query_with_chat)
        except Exception:
            res = await db_exec(_query_without_chat)

        return [_normalize_signup_row(r) for r in (res.data or []) if isinstance(r, dict)]

    async def upsert_signup(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(
            lambda: db.table("signups").upsert(payload, on_conflict="game_id,player_id").execute()
        )
        return res.data[0] if res.data else payload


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