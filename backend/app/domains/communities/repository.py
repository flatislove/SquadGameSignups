from __future__ import annotations

from datetime import time
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.communities.models import Community, CommunityMember, CommunityRole


class CommunitiesRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, community_id: int) -> Community | None:
        stmt = select(Community).where(Community.id == community_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_chat_id(self, chat_id: int) -> Community | None:
        stmt = select(Community).where(Community.chat_id == chat_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_for_user(self, user_id: int) -> list[Community]:
        stmt = (
            select(Community)
            .join(CommunityMember, CommunityMember.community_id == Community.id)
            .where(CommunityMember.user_id == user_id, Community.is_active.is_(True))
            .order_by(Community.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create_community(
        self,
        *,
        chat_id: int,
        title: str,
        chat_type: str = "group",
        is_active: bool = True,
        default_player_limit: int = 18,
        default_start_time: time | None = None,
        default_venue_id: UUID | None = None,
        scoreboard_enabled: bool = False,
        game_day_weekday: int | None = None,
        settings: dict | None = None,
    ) -> Community:
        community = Community(
            chat_id=chat_id,
            chat_type=chat_type,
            title=title,
            is_active=is_active,
            default_player_limit=default_player_limit,
            default_start_time=default_start_time,
            default_venue_id=default_venue_id,
            scoreboard_enabled=scoreboard_enabled,
            game_day_weekday=game_day_weekday,
            settings=settings if settings is not None else {"use_scoreboard": False},
        )
        self.session.add(community)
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

    async def add_member(
        self,
        *,
        community_id: int,
        user_id: int,
        role: CommunityRole = CommunityRole.MEMBER,
    ) -> CommunityMember:
        member = CommunityMember(
            community_id=community_id,
            user_id=user_id,
            role=role,
        )
        self.session.add(member)
        await self.session.flush()
        return member

    async def ensure_member(
        self,
        *,
        community_id: int,
        user_id: int,
        role: CommunityRole = CommunityRole.MEMBER,
    ) -> CommunityMember:
        existing = await self.get_member(community_id, user_id)
        if existing is not None:
            return existing
        return await self.add_member(community_id=community_id, user_id=user_id, role=role)

    async def get_member(self, community_id: int, user_id: int) -> CommunityMember | None:
        stmt = select(CommunityMember).where(
            CommunityMember.community_id == community_id,
            CommunityMember.user_id == user_id,
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_members(self, community_id: int) -> list[CommunityMember]:
        stmt = (
            select(CommunityMember)
            .where(CommunityMember.community_id == community_id)
            .order_by(CommunityMember.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())