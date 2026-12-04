from __future__ import annotations

from typing import Any

from backend.core.auth import CurrentUser
from backend.core.errors import ForbiddenError, NotFoundError
from backend.core.permissions import resolve_access_context
from backend.modules.groups.repo import GroupsRepo
from backend.modules.groups.schemas import (
    ActivityCreateSchema,
    ActivityUpdateSchema,
    GroupUpsertSchema,
    VenueCreateSchema,
    VenueUpdateSchema,
)


class GroupsService:
    def __init__(self, repo: GroupsRepo | None = None) -> None:
        self.repo = repo or GroupsRepo()

    def get_default_settings(self) -> dict[str, Any]:
        return self.repo.get_default_group_settings()

    async def list_groups(self) -> list[dict[str, Any]]:
        return await self.repo.list_groups()

    async def get_group_settings(self, chat_id: int) -> dict[str, Any]:
        group = await self.repo.get_group(chat_id)
        raw = group.get("settings") if group and isinstance(group.get("settings"), dict) else {}
        return {**self.get_default_settings(), **raw}

    async def upsert_group(self, data: GroupUpsertSchema, user: CurrentUser) -> dict[str, Any]:
        existing = await self.repo.get_group(data.chat_id)
        if existing is not None:
            ctx = await resolve_access_context(user, data.chat_id)
            if not ctx.is_admin:
                raise ForbiddenError("Недостаточно прав для изменения группы")
        existing_settings = (
            existing.get("settings")
            if existing and isinstance(existing.get("settings"), dict)
            else {}
        )
        merged_settings = {
            **self.get_default_settings(),
            **existing_settings,
            **(data.settings or {}),
        }
        return await self.repo.upsert_group(
            {
                "chat_id": data.chat_id,
                "title": data.title.strip(),
                "owner_id": data.owner_id if data.owner_id is not None else user.id,
                "settings": merged_settings,
            }
        )

    async def update_group_settings(
        self,
        chat_id: int,
        payload: dict[str, Any],
        user: CurrentUser,
    ) -> dict[str, Any]:
        ctx = await resolve_access_context(user, chat_id)
        if not ctx.is_admin:
            raise ForbiddenError("Недостаточно прав для изменения настроек группы")

        raw_patch = (
            payload.get("settings")
            if isinstance(payload, dict) and isinstance(payload.get("settings"), dict)
            else (payload if isinstance(payload, dict) else {})
        )
        replace = bool(payload.get("replace", False)) if isinstance(payload, dict) else False
        title = (
            payload.get("title").strip()
            if isinstance(payload, dict) and isinstance(payload.get("title"), str) and payload.get("title").strip()
            else None
        )

        allowed_keys = set(self.get_default_settings().keys())
        clean_patch: dict[str, Any] = {}
        for key, value in raw_patch.items():
            if key not in allowed_keys:
                continue
            if key == "use_scoreboard":
                clean_patch[key] = bool(value)
            elif key == "spots_count":
                if value in (None, ""):
                    clean_patch[key] = 18
                else:
                    parsed_spots = int(value)
                    if parsed_spots <= 0:
                        raise ValueError("Количество мест должно быть больше 0")
                    clean_patch[key] = parsed_spots
            elif key == "base_price":
                if value in (None, ""):
                    clean_patch[key] = 0
                else:
                    parsed_price = float(value)
                    if parsed_price < 0:
                        raise ValueError("Базовая цена должна быть неотрицательной")
                    clean_patch[key] = parsed_price
            elif key in ("start_time", "end_time", "venue_id"):
                clean_str = str(value).strip() if value is not None else ""
                clean_patch[key] = clean_str or None
            elif key in ("organizer", "requisites"):
                clean_patch[key] = str(value).strip() if value is not None else ""

        return await self.repo.update_group_settings(
            chat_id=chat_id,
            settings_patch=clean_patch,
            replace=replace,
            title=title,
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

    async def list_actions(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        return await self.repo.list_actions(chat_id=chat_id)

    async def create_action(self, data: ActivityCreateSchema, user: CurrentUser) -> dict[str, Any]:
        if data.chat_id is not None:
            ctx = await resolve_access_context(user, data.chat_id)
            if not ctx.is_admin:
                raise ForbiddenError("Недостаточно прав для добавления активности")
        cleaned_title = data.title.strip()
        if not cleaned_title:
            raise ValueError("Название активности не может быть пустым")
        return await self.repo.create_action(
            {
                "chat_id": data.chat_id,
                "title": cleaned_title,
                "points": float(data.points),
            }
        )

    async def update_action(
        self,
        action_id: int | str,
        data: ActivityUpdateSchema,
        user: CurrentUser,
    ) -> dict[str, Any]:
        existing = await self.repo.get_action(action_id)
        if existing is None:
            raise NotFoundError("Активность не найдена")

        target_chat_id = data.chat_id if data.chat_id is not None else existing.get("chat_id")
        if target_chat_id is not None:
            ctx = await resolve_access_context(user, target_chat_id)
            if not ctx.is_admin:
                raise ForbiddenError("Недостаточно прав для изменения активности")

        payload: dict[str, Any] = {}
        if data.title is not None:
            cleaned_title = data.title.strip()
            if not cleaned_title:
                raise ValueError("Название активности не может быть пустым")
            payload["title"] = cleaned_title
        if data.points is not None:
            payload["points"] = float(data.points)
        if data.chat_id is not None:
            payload["chat_id"] = data.chat_id
        if getattr(data, "is_active", None) is not None:
            payload["is_active"] = bool(data.is_active)

        if not payload:
            return existing

        updated = await self.repo.update_action(action_id, payload)
        if updated is None:
            raise NotFoundError("Активность не найдена")
        return updated

    async def delete_action(self, action_id: int | str, user: CurrentUser) -> None:
        existing = await self.repo.get_action(action_id)
        if existing is None:
            raise NotFoundError("Активность не найдена")

        target_chat_id = existing.get("chat_id")
        if target_chat_id is not None:
            ctx = await resolve_access_context(user, target_chat_id)
            if not ctx.is_admin:
                raise ForbiddenError("Недостаточно прав для удаления активности")

        deleter = getattr(self.repo, "delete_action", None)
        if callable(deleter):
            deleted = await deleter(action_id)
            if not deleted:
                raise NotFoundError("Активность не найдена")
        else:
            await self.repo.update_action(action_id, {"is_active": False})