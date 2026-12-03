from __future__ import annotations

from typing import Any

from backend.core.auth import CurrentUser
from backend.core.errors import ForbiddenError, NotFoundError
from backend.core.permissions import resolve_access_context
from backend.modules.groups.repo import GroupsRepo
from backend.modules.groups.schemas import GroupUpsertSchema, VenueCreateSchema, VenueUpdateSchema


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

    async def update_venue(
        self,
        venue_id: int | str,
        data: VenueUpdateSchema,
        user: CurrentUser,
    ) -> dict[str, Any]:
        existing = await self.repo.get_venue(venue_id)
        if existing is None:
            raise NotFoundError("Площадка не найдена")

        target_chat_id = data.chat_id if data.chat_id is not None else existing.get("chat_id")
        if target_chat_id is not None:
            ctx = await resolve_access_context(user, target_chat_id)
            if not ctx.is_admin:
                raise ForbiddenError("Недостаточно прав для изменения площадки")

        payload: dict[str, Any] = {}
        if data.name is not None:
            cleaned_name = data.name.strip()
            if not cleaned_name:
                raise ValueError("Название площадки не может быть пустым")
            payload["name"] = cleaned_name
        if data.map_link is not None:
            payload["map_link"] = data.map_link.strip()
        if data.chat_id is not None:
            payload["chat_id"] = data.chat_id

        if not payload:
            return existing

        updated = await self.repo.update_venue(venue_id, payload)
        if updated is None:
            raise NotFoundError("Площадка не найдена")
        return updated

    async def delete_venue(self, venue_id: int | str, user: CurrentUser) -> None:
        existing = await self.repo.get_venue(venue_id)
        if existing is None:
            raise NotFoundError("Площадка не найдена")

        target_chat_id = existing.get("chat_id")
        if target_chat_id is not None:
            ctx = await resolve_access_context(user, target_chat_id)
            if not ctx.is_admin:
                raise ForbiddenError("Недостаточно прав для удаления площадки")

        deleted = await self.repo.delete_venue(venue_id)
        if not deleted:
            raise NotFoundError("Площадка не найдена")