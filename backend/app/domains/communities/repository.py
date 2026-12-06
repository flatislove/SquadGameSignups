from __future__ import annotations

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

    async def get_by_slug(self, slug: str) -> Community | None:
        stmt = select(Community).where(Community.slug == slug)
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
        slug: str,
        name: str,
        description: str | None,
        default_recipient: str | None,
    ) -> Community:
        community = Community(
            slug=slug,
            name=name,
            description=description,
            default_recipient=default_recipient,
            is_active=True,
        )
        self.session.add(community)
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