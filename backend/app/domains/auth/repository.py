from __future__ import annotations

from uuid import NAMESPACE_DNS, UUID, uuid5

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.auth.models import User
from backend.app.domains.players.models import Player


def _build_player_display_name(
    *,
    first_name: str | None,
    last_name: str | None,
    username: str | None,
    tg_user_id: int,
) -> str:
    full_name = " ".join(
        part.strip() for part in (first_name, last_name) if part and part.strip()
    ).strip()
    if full_name:
        return full_name
    if username and username.strip():
        return username.strip()
    return f"Player {tg_user_id}"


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

    async def upsert_from_telegram(
        self,
        *,
        tg_user_id: int,
        first_name: str,
        last_name: str | None,
        username: str | None,
        gender: str | None = None,
    ) -> User:
        user = await self.get_by_tg_user_id(tg_user_id)
        if user is None:
            user = User(
                id=uuid5(NAMESPACE_DNS, f"tg-user:{tg_user_id}"),
                tg_user_id=tg_user_id,
                first_name=first_name,
                last_name=last_name,
                username=username,
                gender=gender or "unknown",
                is_superuser=False,
            )
            self.session.add(user)
        else:
            user.first_name = first_name
            user.last_name = last_name
            user.username = username
            if gender:
                user.gender = gender

        await self.session.flush()
        return user

    async def ensure_community_player(
        self,
        *,
        community_id: UUID,
        user: User,
        tg_user_id: int,
        first_name: str | None,
        last_name: str | None,
        username: str | None,
    ) -> Player:
        stmt = (
            select(Player)
            .where(
                Player.community_id == community_id,
                or_(
                    Player.user_id == user.id,
                    Player.telegram_id == tg_user_id,
                ),
            )
            .order_by((Player.user_id == user.id).desc())
        )
        result = await self.session.execute(stmt)
        player = result.scalars().first()

        display_name = _build_player_display_name(
            first_name=first_name,
            last_name=last_name,
            username=username,
            tg_user_id=tg_user_id,
        )
        resolved_gender = getattr(user, "gender", "unknown") or "unknown"

        if player is None:
            player = Player(
                community_id=community_id,
                user_id=user.id,
                telegram_id=tg_user_id,
                telegram_username=username,
                name=display_name,
                gender=resolved_gender,
                is_active=True,
            )
            self.session.add(player)
        else:
            player.user_id = user.id
            player.telegram_id = tg_user_id
            player.telegram_username = username
            player.is_active = True
            if not player.name or not player.name.strip():
                player.name = display_name

        await self.session.flush()
        return player