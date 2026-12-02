from __future__ import annotations

from typing import Any

from backend.core.auth import CurrentUser
from backend.core.db import parse_int_or_none
from backend.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.core.permissions import resolve_access_context
from backend.modules.games.repo import GamesRepo
from backend.modules.games.schemas import GameCreateSchema, SignupCreateSchema


class GamesService:
    def __init__(self, repo: GamesRepo | None = None) -> None:
        self.repo = repo or GamesRepo()

    async def get_game(self, game_id: str) -> dict[str, Any]:
        game = await self.repo.get_game(game_id)
        if not game:
            raise NotFoundError("Игра не найдена")
        return game

    async def ensure_game_writable(
        self,
        game_id: str,
        user: CurrentUser,
        allow_closed_edit: bool = False,
    ) -> dict[str, Any]:
        game = await self.get_game(game_id)
        chat_id = parse_int_or_none(game.get("chat_id"))
        ctx = await resolve_access_context(user, chat_id)
        if not ctx.is_stats:
            raise ForbiddenError("Недостаточно прав для изменения игры")

        game_status = str(game.get("status") or "").strip().lower()
        if game_status == "cancelled":
            raise ConflictError("Отменённая игра недоступна для изменения")
        can_edit = bool(allow_closed_edit or game.get("is_editing_closed"))
        if game_status == "closed" and not can_edit:
            raise ConflictError("Игровой день закрыт")
        return game

    async def list_games(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        return await self.repo.list_games(chat_id=chat_id)

    async def create_game(self, data: GameCreateSchema, user: CurrentUser) -> dict[str, Any]:
        ctx = await resolve_access_context(user, data.chat_id)
        if not ctx.is_admin:
            raise ForbiddenError("Недостаточно прав для создания игры")
        return await self.repo.create_game(
            {
                "chat_id": data.chat_id,
                "venue_id": data.venue_id,
                "date": data.date.isoformat(),
                "start_time": data.start_time.isoformat(),
                "end_time": data.end_time.isoformat(),
                "entry_fee": data.entry_fee,
                "player_limit": data.player_limit,
                "organizer_name": data.organizer_name.strip(),
                "payment_details": data.payment_details.strip(),
                "status": data.status,
                "publish_at": data.publish_at.isoformat() if data.publish_at else None,
            }
        )

    async def list_signups(self, game_id: str) -> list[dict[str, Any]]:
        await self.get_game(game_id)
        return await self.repo.list_signups(game_id)

    async def upsert_signup(self, data: SignupCreateSchema, user: CurrentUser) -> dict[str, Any]:
        await self.ensure_game_writable(data.game_id, user)
        return await self.repo.upsert_signup(
            {
                "game_id": data.game_id,
                "player_id": data.player_id,
                "signup_status": data.signup_status,
            }
        )