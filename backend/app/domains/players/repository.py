from __future__ import annotations

from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.players.models import Player, PlayerGender


class PlayersRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_by_community(
        self,
        community_id: UUID,
        *,
        include_inactive: bool = False,
    ) -> list[Player]:
        stmt = select(Player).where(Player.community_id == community_id)
        if not include_inactive:
            stmt = stmt.where(Player.is_active.is_(True))
        stmt = stmt.order_by(Player.name.asc(), Player.created_at.asc())
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id(self, community_id: UUID, player_id: UUID) -> Player | None:
        stmt = select(Player).where(
            Player.community_id == community_id,
            Player.id == player_id,
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def create(
        self,
        *,
        community_id: UUID,
        name: str,
        gender: PlayerGender = "unknown",
        telegram_id: int | None = None,
        telegram_username: str | None = None,
        user_id: UUID | None = None,
        is_active: bool = True,
    ) -> Player:
        player = Player(
            community_id=community_id,
            name=name.strip(),
            gender=gender,
            telegram_id=telegram_id,
            telegram_username=telegram_username,
            user_id=user_id,
            is_active=is_active,
        )
        self.session.add(player)
        await self.session.flush()
        return player

    async def ensure_for_user(
        self,
        *,
        community_id: UUID,
        user_id: UUID,
        telegram_id: int,
        telegram_username: str | None,
        display_name: str,
        gender: PlayerGender = "unknown",
    ) -> Player:
        stmt = (
            select(Player)
            .where(
                Player.community_id == community_id,
                or_(
                    Player.user_id == user_id,
                    Player.telegram_id == telegram_id,
                ),
            )
            .order_by((Player.user_id == user_id).desc())
        )
        result = await self.session.execute(stmt)
        player = result.scalars().first()

        if player is None:
            return await self.create(
                community_id=community_id,
                user_id=user_id,
                telegram_id=telegram_id,
                telegram_username=telegram_username,
                name=display_name,
                gender=gender,
                is_active=True,
            )

        player.user_id = user_id
        player.telegram_id = telegram_id
        player.telegram_username = telegram_username
        player.is_active = True
        if not player.name or not player.name.strip():
            player.name = display_name
        await self.session.flush()
        return player