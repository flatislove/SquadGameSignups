from __future__ import annotations

from typing import Any

from backend.core.auth import CurrentUser
from backend.core.errors import ForbiddenError
from backend.core.permissions import resolve_access_context
from backend.modules.players.repo import PlayersRepo
from backend.modules.players.schemas import PlayerCreateSchema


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

    async def list_ratings(self, chat_id: int) -> list[dict[str, Any]]:
        return await self.repo.list_ratings(chat_id=chat_id)