from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import BadRequestError, ConflictError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.players.repository import PlayersRepository
from backend.app.domains.players.schemas import PlayerCreate, PlayerResponse

logger = logging.getLogger(__name__)


class PlayersService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.repo = PlayersRepository(session)
        self.bot = bot
        self.communities = CommunitiesService(session, bot=bot)

    async def list_players(
        self,
        community_id: UUID,
        tg_user_id: int,
        *,
        include_inactive: bool = False,
    ) -> list[PlayerResponse]:
        await self.communities.ensure_member(community_id, tg_user_id)
        players = await self.repo.list_by_community(
            community_id,
            include_inactive=include_inactive,
        )
        return [PlayerResponse.model_validate(item) for item in players]

    async def create_player(
        self,
        community_id: UUID,
        tg_user_id: int,
        payload: PlayerCreate,
    ) -> PlayerResponse:
        await self.communities.ensure_manager(community_id, tg_user_id)

        cleaned_name = payload.name.strip()
        if not cleaned_name:
            raise BadRequestError("Player name cannot be empty")

        cleaned_username = (
            payload.telegram_username.lstrip("@").strip()
            if payload.telegram_username
            else None
        ) or None

        try:
            async with self.session.begin_nested():
                player = await self.repo.create(
                    community_id=community_id,
                    name=cleaned_name,
                    role=payload.role,
                    gender=payload.gender,
                    telegram_id=payload.telegram_id,
                    telegram_username=cleaned_username,
                    user_id=payload.user_id,
                    is_active=payload.is_active,
                )
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            logger.warning(
                "IntegrityError while creating player in community_id=%s tg_user_id=%s",
                community_id,
                tg_user_id,
                exc_info=True,
            )
            raise ConflictError(
                "Player with this user or telegram account already exists in community"
            ) from exc

        await self.session.refresh(player)
        return PlayerResponse.model_validate(player)
