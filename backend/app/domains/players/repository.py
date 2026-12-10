from __future__ import annotations

import logging
from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.communities.telegram_roles import normalize_telegram_role
from backend.app.domains.players.models import Player

logger = logging.getLogger(__name__)

TelegramGroupRole = Literal["creator", "administrator", "member"]
PlayerGender = Literal["male", "female", "unknown"]


def _normalize_gender(gender: str | None) -> PlayerGender:
    if isinstance(gender, str):
        cleaned = gender.strip().lower()
        if cleaned == "male":
            return "male"
        if cleaned == "female":
            return "female"
    return "unknown"


def _normalize_username(username: str | None) -> str | None:
    if isinstance(username, str):
        cleaned = username.lstrip("@").strip()
        return cleaned if cleaned else None
    return None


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
        stmt = stmt.order_by(Player.name.asc(), Player.created_at.asc(), Player.id.asc())
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id(self, community_id: UUID, player_id: UUID) -> Player | None:
        stmt = select(Player).where(
            Player.community_id == community_id,
            Player.id == player_id,
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def _find_existing_for_user(
        self,
        *,
        community_id: UUID,
        user_id: UUID,
        telegram_id: int,
    ) -> Player | None:
        stmt = (
            select(Player)
            .where(
                Player.community_id == community_id,
                or_(
                    Player.user_id == user_id,
                    Player.telegram_id == telegram_id,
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

    async def create(
        self,
        *,
        community_id: UUID,
        name: str,
        role: TelegramGroupRole | str | None = "member",
        gender: PlayerGender | str | None = "unknown",
        telegram_id: int | None = None,
        telegram_username: str | None = None,
        user_id: UUID | None = None,
        is_active: bool = True,
    ) -> Player:
        now = utc_now()
        clean_name = name.strip() or (f"Player {telegram_id}" if telegram_id else "Player")
        normalized_role = normalize_telegram_role(role) or "member"
        normalized_gender = _normalize_gender(gender)
        clean_username = _normalize_username(telegram_username)

        player = Player(
            id=uuid4(),
            community_id=community_id,
            name=clean_name,
            role=normalized_role,
            gender=normalized_gender,
            telegram_id=telegram_id,
            telegram_username=clean_username,
            user_id=user_id,
            is_active=is_active,
            created_at=now,
            updated_at=now,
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
        role: TelegramGroupRole | str | None = None,
        gender: PlayerGender | str | None = "unknown",
    ) -> Player:
        now = utc_now()
        clean_name = display_name.strip() or f"Player {telegram_id}"
        clean_username = _normalize_username(telegram_username)
        normalized_role = normalize_telegram_role(role)
        normalized_gender = _normalize_gender(gender)

        player = await self._find_existing_for_user(
            community_id=community_id,
            user_id=user_id,
            telegram_id=telegram_id,
        )

        if player is None:
            try:
                async with self.session.begin_nested():
                    return await self.create(
                        community_id=community_id,
                        user_id=user_id,
                        telegram_id=telegram_id,
                        telegram_username=clean_username,
                        name=clean_name,
                        role=normalized_role or "member",
                        gender=normalized_gender,
                        is_active=True,
                    )
            except IntegrityError:
                logger.debug(
                    "Concurrent insert on Player for community_id=%s telegram_id=%s; re-querying",
                    community_id,
                    telegram_id,
                )
                player = await self._find_existing_for_user(
                    community_id=community_id,
                    user_id=user_id,
                    telegram_id=telegram_id,
                )
                if player is None:
                    raise

        changed = False
        if player.user_id != user_id:
            player.user_id = user_id
            changed = True
        if player.telegram_id != telegram_id:
            player.telegram_id = telegram_id
            changed = True
        if player.telegram_username != clean_username:
            player.telegram_username = clean_username
            changed = True
        if not player.is_active:
            player.is_active = True
            changed = True
        if normalized_role is not None and player.role != normalized_role:
            player.role = normalized_role
            changed = True
        if not player.name or not player.name.strip():
            player.name = clean_name
            changed = True
        if player.gender == "unknown" and normalized_gender != "unknown":
            player.gender = normalized_gender
            changed = True
        if changed and hasattr(player, "updated_at"):
            player.updated_at = now

        await self.session.flush()
        return player
