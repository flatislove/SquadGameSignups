from __future__ import annotations

from copy import deepcopy
from typing import Any

from backend.core.db import db_exec, get_db

DEFAULT_GROUP_SETTINGS: dict[str, Any] = {
    "use_scoreboard": False,
    "spots_count": 18,
    "base_price": 0,
    "start_time": None,
    "end_time": None,
    "venue_id": None,
    "organizer": "",
    "requisites": "",
}


class GroupsRepo:
    def get_default_group_settings(self) -> dict[str, Any]:
        return deepcopy(DEFAULT_GROUP_SETTINGS)

    async def list_groups(self) -> list[dict[str, Any]]:
        db = get_db()
        res = await db_exec(lambda: db.table("groups").select("*").order("title").execute())
        return res.data or []

    async def get_group(self, chat_id: int) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("groups").select("*").eq("chat_id", chat_id).limit(1).execute())
        return res.data[0] if res.data else None

    async def upsert_group(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("groups").upsert(payload, on_conflict="chat_id").execute())
        return res.data[0] if res.data else payload

    async def update_group_settings(
        self,
        chat_id: int,
        settings_patch: dict[str, Any],
        *,
        replace: bool = False,
        title: str | None = None,
    ) -> dict[str, Any]:
        db = get_db()
        existing = await self.get_group(chat_id)
        current_settings = (
            existing.get("settings")
            if existing and isinstance(existing.get("settings"), dict)
            else {}
        )
        clean_patch = dict(settings_patch or {})

        next_settings = (
            {**self.get_default_group_settings(), **clean_patch}
            if replace
            else {**self.get_default_group_settings(), **current_settings, **clean_patch}
        )

        if existing:
            update_payload: dict[str, Any] = {"settings": next_settings}
            if title is not None:
                update_payload["title"] = title
            res = await db_exec(
                lambda: db.table("groups").update(update_payload).eq("chat_id", chat_id).execute()
            )
            if res.data:
                return res.data[0]
            refreshed = await self.get_group(chat_id)
            return refreshed or {**existing, **update_payload}

        insert_payload: dict[str, Any] = {
            "chat_id": chat_id,
            "title": title if title is not None else f"Group {chat_id}",
            "settings": next_settings,
        }
        res = await db_exec(lambda: db.table("groups").insert(insert_payload).execute())
        return res.data[0] if res.data else insert_payload

    async def list_venues(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        db = get_db()
        if chat_id is not None:
            res = await db_exec(lambda: db.table("venues").select("*").eq("chat_id", chat_id).order("name").execute())
        else:
            res = await db_exec(lambda: db.table("venues").select("*").order("name").execute())
        return res.data or []

    async def get_venue(self, venue_id: int | str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("venues").select("*").eq("id", venue_id).limit(1).execute())
        return res.data[0] if res.data else None

    async def create_venue(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("venues").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def update_venue(self, venue_id: int | str, payload: dict[str, Any]) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(lambda: db.table("venues").update(payload).eq("id", venue_id).execute())
        return res.data[0] if res.data else None

    async def delete_venue(self, venue_id: int | str) -> bool:
        db = get_db()
        existing = await self.get_venue(venue_id)
        if existing is None:
            return False
        await db_exec(lambda: db.table("venues").delete().eq("id", venue_id).execute())
        return True

    async def list_actions(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        db = get_db()
        if chat_id is not None:
            res = await db_exec(
                lambda: db.table("community_actions").select("*").eq("chat_id", chat_id).order("title").execute()
            )
        else:
            res = await db_exec(lambda: db.table("community_actions").select("*").order("title").execute())
        return res.data or []

    async def get_action(self, action_id: int | str) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(
            lambda: db.table("community_actions").select("*").eq("id", action_id).limit(1).execute()
        )
        return res.data[0] if res.data else None

    async def create_action(self, payload: dict[str, Any]) -> dict[str, Any]:
        db = get_db()
        res = await db_exec(lambda: db.table("community_actions").insert(payload).execute())
        return res.data[0] if res.data else payload

    async def update_action(self, action_id: int | str, payload: dict[str, Any]) -> dict[str, Any] | None:
        db = get_db()
        res = await db_exec(
            lambda: db.table("community_actions").update(payload).eq("id", action_id).execute()
        )
        return res.data[0] if res.data else None

    async def delete_action(self, action_id: int | str) -> bool:
        db = get_db()
        existing = await self.get_action(action_id)
        if existing is None:
            return False
        await db_exec(lambda: db.table("community_actions").delete().eq("id", action_id).execute())
        return True