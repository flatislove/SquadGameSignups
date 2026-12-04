from __future__ import annotations

from typing import Any

from backend.core.auth import CurrentUser
from backend.core.errors import ForbiddenError, NotFoundError
from backend.core.permissions import resolve_access_context
from backend.modules.players.repo import PlayersRepo
from backend.modules.players.schemas import PlayerCreateSchema, PlayerUpdateSchema


class PlayersService:
    def __init__(self, repo: PlayersRepo | None = None) -> None:
        self.repo = repo or PlayersRepo()

    async def list_players(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        return await self.repo.list_players(chat_id=chat_id)

    async def create_player(self, data: PlayerCreateSchema, user: CurrentUser) -> dict[str, Any]:
        if data.chat_id is not None:
            ctx = await resolve_access_context(user, data.chat_id)
            if not ctx.is_stats:
                raise ForbiddenError("Недостаточно прав для добавления игрока")
        return await self.repo.create_player(
            {
                "chat_id": data.chat_id,
                "telegram_id": data.telegram_id,
                "telegram_username": data.telegram_username,
                "name": data.name.strip(),
                "gender": data.gender,
            }
        )

    async def update_player(
        self,
        player_id: str,
        data: PlayerUpdateSchema,
        user: CurrentUser,
    ) -> dict[str, Any]:
        existing = await self.repo.get_player(player_id)
        if not existing:
            raise NotFoundError("Игрок не найден")

        target_chat_id = data.chat_id if data.chat_id is not None else existing.get("chat_id")
        if target_chat_id is not None:
            ctx = await resolve_access_context(user, int(target_chat_id))
            if not ctx.is_stats:
                raise ForbiddenError("Недостаточно прав для обновления игрока")

        fields_set = data.model_fields_set
        update_payload: dict[str, Any] = {}

        if "chat_id" in fields_set:
            update_payload["chat_id"] = data.chat_id
        if "telegram_id" in fields_set:
            update_payload["telegram_id"] = data.telegram_id
        if "telegram_username" in fields_set:
            update_payload["telegram_username"] = data.telegram_username
        if "name" in fields_set and data.name is not None:
            update_payload["name"] = data.name.strip()
        if "gender" in fields_set and data.gender is not None:
            update_payload["gender"] = data.gender
        if "is_active" in fields_set and data.is_active is not None:
            update_payload["is_active"] = bool(data.is_active)

        if not update_payload:
            return existing

        updated = await self.repo.update_player(
            player_id=player_id,
            payload=update_payload,
            chat_id=existing.get("chat_id"),
        )
        if not updated:
            raise NotFoundError("Игрок не найден")
        return updated

    async def delete_player(
        self,
        player_id: str,
        user: CurrentUser,
        chat_id: int | None = None,
    ) -> None:
        existing = await self.repo.get_player(player_id)
        if not existing:
            raise NotFoundError("Игрок не найден")

        target_chat_id = chat_id if chat_id is not None else existing.get("chat_id")
        if target_chat_id is not None:
            ctx = await resolve_access_context(user, int(target_chat_id))
            if not ctx.is_stats:
                raise ForbiddenError("Недостаточно прав для удаления игрока")

        deleter = getattr(self.repo, "delete_player", None)
        if callable(deleter):
            deleted = await deleter(player_id=player_id, chat_id=existing.get("chat_id"))
            if not deleted:
                raise NotFoundError("Игрок не найден")
        else:
            await self.repo.update_player(
                player_id=player_id,
                payload={"is_active": False},
                chat_id=existing.get("chat_id"),
            )

    async def list_ratings(self, chat_id: int) -> list[dict[str, Any]]:
        return await self.repo.list_ratings(chat_id=chat_id)