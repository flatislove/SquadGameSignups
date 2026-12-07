from __future__ import annotations

from typing import Literal
from uuid import NAMESPACE_DNS, UUID, uuid5

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.auth.models import User
from backend.app.domains.players.models import Player

TelegramGroupRole = Literal["creator", "administrator", "member"]


def _normalize_role(role: str | None) -> TelegramGroupRole | None:
    if role == "creator":
        return "creator"
    if role == "administrator":
        return "administrator"
    if role == "member":
        return "member"
    return None


def _build_player_display_name(
    *,
    first_name: str | None,
    username: str | None,
    tg_user_id: int,
) -> str:
    if first_name and first_name.strip():
        return first_name.strip()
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
        username: str | None,
    ) -> User:
        user = await self.get_by_tg_user_id(tg_user_id)
        if user is None:
            user = User(
                id=uuid5(NAMESPACE_DNS, f"tg-user:{tg_user_id}"),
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
        user: User,
        tg_user_id: int,
        first_name: str | None,
        username: str | None,
        role: TelegramGroupRole | str | None = None,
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
            username=username,
            tg_user_id=tg_user_id,
        )
        normalized_role = _normalize_role(role)

        if player is None:
            player = Player(
                community_id=community_id,
                user_id=user.id,
                telegram_id=tg_user_id,
                telegram_username=username,
                name=display_name,
                role=normalized_role or "member",
                is_active=True,
            )
            self.session.add(player)
        else:
            player.user_id = user.id
            player.telegram_id = tg_user_id
            player.telegram_username = username
            player.is_active = True
            if normalized_role is not None and player.role != normalized_role:
                player.role = normalized_role
            if not player.name or not player.name.strip():
                player.name = display_name

        await self.session.flush()
        return player