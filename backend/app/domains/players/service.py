from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.players.repository import PlayersRepository
from backend.app.domains.players.schemas import PlayerCreate, PlayerResponse


class PlayersService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.repo = PlayersRepository(session)
        self.bot = bot

    async def list_players(
        self,
        community_id: UUID,
        *,
        include_inactive: bool = False,
    ) -> list[PlayerResponse]:
        players = await self.repo.list_by_community(
            community_id,
            include_inactive=include_inactive,
        )
        return [PlayerResponse.model_validate(item) for item in players]

    async def create_player(
        self,
        community_id: UUID,
        payload: PlayerCreate,
    ) -> PlayerResponse:
        player = await self.repo.create(
            community_id=community_id,
            name=payload.name,
            role=payload.role,
            gender=payload.gender,
            telegram_id=payload.telegram_id,
            telegram_username=payload.telegram_username,
            user_id=payload.user_id,
            is_active=payload.is_active,
        )
        await self.session.commit()
        return PlayerResponse.model_validate(player)