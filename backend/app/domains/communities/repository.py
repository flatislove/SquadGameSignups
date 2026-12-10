from __future__ import annotations

from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.communities.models import Community, CommunityRole
from backend.app.domains.players.models import Player


class CommunitiesRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, community_id: UUID) -> Community | None:
        stmt = select(Community).where(Community.id == community_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_chat_id(self, chat_id: int) -> Community | None:
        stmt = select(Community).where(Community.chat_id == chat_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_active(self) -> list[Community]:
        stmt = (
            select(Community)
            .where(Community.is_active.is_(True))
            .order_by(Community.created_at.asc(), Community.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create_community(
        self,
        *,
        id: UUID | None = None,
        chat_id: int,
        title: str,
        chat_type: str = "group",
        is_active: bool = True,
    ) -> Community:
        community = Community(
            id=id if id is not None else uuid4(),
            chat_id=chat_id,
            chat_type=chat_type,
            title=title,
            is_active=is_active,
        )
        self.session.add(community)
        await self.session.flush()
        return community

    async def update_community(
        self,
        community: Community,
        *,
        title: str | None = None,
        is_active: bool | None = None,
    ) -> Community:
        if title is not None:
            community.title = title
        if is_active is not None:
            community.is_active = is_active
        await self.session.flush()
        return community

    async def update_telegram_chat(
        self,
        community: Community,
        *,
        title: str,
        chat_type: str,
        is_active: bool = True,
    ) -> Community:
        community.title = title
        community.chat_type = chat_type
        community.is_active = is_active
        await self.session.flush()
        return community

    async def sync_player_role_if_exists(
        self,
        community_id: UUID,
        tg_user_id: int,
        role: CommunityRole,
    ) -> None:
        stmt = select(Player).where(
            Player.community_id == community_id,
            Player.telegram_id == tg_user_id,
        )
        player = (await self.session.execute(stmt)).scalars().first()
        if player is not None and player.role != role.value:
            player.role = role.value
            await self.session.flush()
