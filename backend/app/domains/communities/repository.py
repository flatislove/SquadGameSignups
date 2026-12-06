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

    async def get_by_chat_id(self, chat_id: int) -> Community | None:
        stmt = select(Community).where(Community.chat_id == chat_id)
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
        description: str | None = None,
        default_recipient: str | None = None,
        chat_id: int | None = None,
        chat_type: str = "group",
        owner_user_id: int | None = None,
    ) -> Community:
        community = Community(
            slug=slug,
            name=name,
            title=name,
            chat_id=chat_id,
            chat_type=chat_type,
            owner_user_id=owner_user_id,
            description=description,
            default_recipient=default_recipient,
            is_active=True,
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
        owner_user_id: int | None = None,
    ) -> Community:
        community.title = title
        community.name = title
        community.chat_type = chat_type
        community.is_active = is_active
        if owner_user_id is not None and community.owner_user_id is None:
            community.owner_user_id = owner_user_id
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