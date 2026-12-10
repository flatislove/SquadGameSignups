from __future__ import annotations

import logging
from uuid import UUID, uuid4

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.auth.models import User
from backend.app.domains.communities.models import CommunityRole
from backend.app.domains.communities.telegram_roles import (
    TelegramGroupRole,
    normalize_telegram_role,
)
from backend.app.domains.players.models import Player
from backend.app.domains.signups.models import CommunityReadModel

logger = logging.getLogger(__name__)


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

    async def _find_community_player(
        self,
        *,
        community_id: UUID,
        user_id: UUID,
        tg_user_id: int,
    ) -> Player | None:
        stmt = (
            select(Player)
            .where(
                Player.community_id == community_id,
                or_(
                    Player.user_id == user_id,
                    Player.telegram_id == tg_user_id,
                ),
            )
            .order_by(
                (Player.user_id == user_id).desc(),
                Player.created_at.asc(),
                Player.id.asc(),
            )
        )
        result = await self.session.execute(stmt)
        return result.scalars().first()

    async def upsert_from_telegram(
        self,
        *,
        tg_user_id: int,
        first_name: str,
        username: str | None,
    ) -> User:
        now = utc_now()
        clean_first = first_name.strip() or f"Player {tg_user_id}"
        clean_username = username.strip() if username is not None and username.strip() else None

        user = await self.get_by_tg_user_id(tg_user_id)
        if user is None:
            user = User(
                id=uuid4(),
                tg_user_id=tg_user_id,
                first_name=clean_first,
                username=clean_username,
                created_at=now,
                updated_at=now,
            )
            try:
                async with self.session.begin_nested():
                    self.session.add(user)
                    await self.session.flush()
                return user
            except IntegrityError:
                existing = await self.get_by_tg_user_id(tg_user_id)
                if existing is None:
                    raise
                user = existing

        changed = False
        if user.first_name != clean_first:
            user.first_name = clean_first
            changed = True
        if user.username != clean_username:
            user.username = clean_username
            changed = True
        if changed and hasattr(user, "updated_at"):
            user.updated_at = now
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
        now = utc_now()
        clean_name = display_name.strip() or f"Player {tg_user_id}"
        clean_username = username.strip() if username is not None and username.strip() else None
        normalized = normalize_telegram_role(role)
        resolved_role = CommunityRole(normalized or CommunityRole.MEMBER.value)

        player = await self._find_community_player(
            community_id=community_id,
            user_id=user_id,
            tg_user_id=tg_user_id,
        )
        if player is None:
            player = Player(
                id=uuid4(),
                community_id=community_id,
                user_id=user_id,
                telegram_id=tg_user_id,
                telegram_username=clean_username,
                name=clean_name,
                role=resolved_role,
                is_active=True,
                created_at=now,
                updated_at=now,
            )
            try:
                async with self.session.begin_nested():
                    self.session.add(player)
                    await self.session.flush()
                return player
            except IntegrityError:
                logger.debug(
                    "Concurrent insert on Player for community_id=%s tg_user_id=%s; re-querying",
                    community_id,
                    tg_user_id,
                )
                existing = await self._find_community_player(
                    community_id=community_id,
                    user_id=user_id,
                    tg_user_id=tg_user_id,
                )
                if existing is None:
                    raise
                player = existing

        changed = False
        if player.user_id != user_id:
            player.user_id = user_id
            changed = True
        if player.telegram_id != tg_user_id:
            player.telegram_id = tg_user_id
            changed = True
        if player.telegram_username != clean_username:
            player.telegram_username = clean_username
            changed = True
        if not player.is_active:
            player.is_active = True
            changed = True
        if normalized is not None and player.role != resolved_role:
            player.role = resolved_role
            changed = True
        if not player.name or not player.name.strip():
            player.name = clean_name
            changed = True
        if changed and hasattr(player, "updated_at"):
            player.updated_at = now

        await self.session.flush()
        return player
