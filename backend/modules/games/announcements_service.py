from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from backend.core.auth import CurrentUser
from backend.core.db import parse_int_or_none
from backend.core.errors import ForbiddenError, NotFoundError
from backend.core.permissions import resolve_access_context
from backend.modules.games.announcements_repo import AnnouncementsRepo
from backend.modules.games.repo import GamesRepo


class AnnouncementsService:
    def __init__(
        self,
        repo: AnnouncementsRepo | None = None,
        games_repo: GamesRepo | None = None,
    ) -> None:
        self.repo = repo or AnnouncementsRepo()
        self.games_repo = games_repo or GamesRepo()

    async def get_announcement(self, game_id: str) -> dict[str, Any]:
        game = await self.games_repo.get_game(game_id)
        if not game:
            raise NotFoundError("Игра не найдена")
        ann = await self.repo.get_by_game_id(game_id)
        if not ann:
            raise NotFoundError("Анонс не найден")
        return ann

    async def save_announcement(
        self,
        game_id: str,
        user: CurrentUser,
        target_chat_ids: list[int] | None = None,
        publish_mode: str = "immediate",
        publish_at: datetime | None = None,
        status: str = "draft",
        payment_reminders: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        game = await self.games_repo.get_game(game_id)
        if not game:
            raise NotFoundError("Игра не найдена")

        chat_id = parse_int_or_none(game.get("chat_id"))
        ctx = await resolve_access_context(user, chat_id)
        if not ctx.is_admin:
            raise ForbiddenError("Недостаточно прав для управления анонсом")

        chats = target_chat_ids if target_chat_ids is not None else ([chat_id] if chat_id is not None else [])
        return await self.repo.upsert(
            {
                "game_id": game_id,
                "chat_id": chat_id,
                "target_chat_ids": chats,
                "status": status,
                "publish_mode": publish_mode,
                "publish_at": publish_at.astimezone(timezone.utc).isoformat() if publish_at else None,
                "payment_reminders": payment_reminders or [],
                "created_by": user.id,
            }
        )

    async def mark_published(self, game_id: str, published_messages: list[dict[str, Any]]) -> dict[str, Any]:
        existing = await self.get_announcement(game_id)
        return await self.repo.upsert(
            {
                **existing,
                "game_id": game_id,
                "status": "published",
                "published_messages": published_messages,
            }
        )