from __future__ import annotations

from uuid import UUID, uuid4

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.auth.models import User
from backend.app.domains.communities.models import CommunityRole
from backend.app.domains.communities.telegram_roles import (
    TelegramGroupRole,
    normalize_telegram_role,
)
from backend.app.domains.players.models import Player
from backend.app.domains.signups.models import CommunityReadModel


class AuthRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_tg_user_id(self, tg_user_id: int) -> User | None:
        stmt = select(User).where(User.tg_user_id == tg_user_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_id(self, user_id: UUID) -> User | None:
        stmt = select(User).where(User.id == user_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_active_community_by_id(
        self,
        community_id: UUID,
    ) -> CommunityReadModel | None:
        stmt = select(CommunityReadModel).where(
            CommunityReadModel.id == community_id,
            CommunityReadModel.is_active.is_(True),
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def upsert_from_telegram(
        self,
        *,
        tg_user_id: int,
        first_name: str,
        username: str | None,
    ) -> User:
        user = await self.get_by_tg_user_id(tg_user_id)
        if user is None:
            user = User(
                id=uuid4(),
                tg_user_id=tg_user_id,
                first_name=first_name,
                username=username,
            )
            self.session.add(user)
        else:
            user.first_name = first_name
            user.username = username

        await self.session.flush()
        return user

    async def ensure_community_player(
        self,
        *,
        community_id: UUID,
        user_id: UUID,
        tg_user_id: int,
        display_name: str,
        username: str | None,
        role: TelegramGroupRole | str | None = None,
    ) -> Player:
        stmt = (
            select(Player)
            .where(
                Player.community_id == community_id,
                or_(
                    Player.user_id == user_id,
                    Player.telegram_id == tg_user_id,
                ),
            )
            .order_by((Player.user_id == user_id).desc())
        )
        result = await self.session.execute(stmt)
        player = result.scalars().first()

        normalized = normalize_telegram_role(role)
        resolved_role = CommunityRole(normalized or "member")

        if player is None:
            player = Player(
                id=uuid4(),
                community_id=community_id,
                user_id=user_id,
                telegram_id=tg_user_id,
                telegram_username=username,
                name=display_name,
                role=resolved_role,
                is_active=True,
            )
            self.session.add(player)
        else:
            player.user_id = user_id
            player.telegram_id = tg_user_id
            player.telegram_username = username
            player.is_active = True
            if normalized is not None and player.role != resolved_role:
                player.role = resolved_role
            if not player.name or not player.name.strip():
                player.name = display_name

        await self.session.flush()
        return player
