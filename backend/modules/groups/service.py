from __future__ import annotations

from typing import Any

from backend.core.auth import CurrentUser
from backend.core.errors import ForbiddenError
from backend.core.permissions import resolve_access_context
from backend.modules.groups.repo import GroupsRepo
from backend.modules.groups.schemas import GroupUpsertSchema, VenueCreateSchema


class GroupsService:
    def __init__(self, repo: GroupsRepo | None = None) -> None:
        self.repo = repo or GroupsRepo()

    async def list_groups(self) -> list[dict[str, Any]]:
        return await self.repo.list_groups()

    async def upsert_group(self, data: GroupUpsertSchema, user: CurrentUser) -> dict[str, Any]:
        existing = await self.repo.get_group(data.chat_id)
        if existing is not None:
            ctx = await resolve_access_context(user, data.chat_id)
            if not ctx.is_admin:
                raise ForbiddenError("Недостаточно прав для изменения группы")
        merged_settings = {"use_scoreboard": False, **(data.settings or {})}
        return await self.repo.upsert_group(
            {
                "chat_id": data.chat_id,
                "title": data.title.strip(),
                "owner_id": data.owner_id if data.owner_id is not None else user.id,
                "settings": merged_settings,
            }
        )

    async def list_venues(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        return await self.repo.list_venues(chat_id=chat_id)

    async def create_venue(self, data: VenueCreateSchema, user: CurrentUser) -> dict[str, Any]:
        if data.chat_id is not None:
            ctx = await resolve_access_context(user, data.chat_id)
            if not ctx.is_admin:
                raise ForbiddenError("Недостаточно прав для добавления площадки")
        return await self.repo.create_venue(
            {
                "chat_id": data.chat_id,
                "name": data.name.strip(),
                "map_link": data.map_link.strip(),
            }
        )