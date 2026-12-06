from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.models import Community, CommunityMember, CommunityRole
from backend.app.domains.communities.repository import CommunitiesRepository
from backend.app.domains.communities.schemas import (
    CommunityCreateRequest,
    CommunityUpdateRequest,
)


class CommunitiesService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = CommunitiesRepository(session)

    async def get_community_or_404(self, community_id: int) -> Community:
        community = await self.repo.get_by_id(community_id)
        if community is None:
            raise NotFoundError("Community not found")
        return community

    async def ensure_member(self, community_id: int, user_id: int) -> CommunityMember:
        await self.get_community_or_404(community_id)
        member = await self.repo.get_member(community_id, user_id)
        if member is None:
            raise ForbiddenError("User is not a member of this community")
        return member

    async def ensure_manager(self, community_id: int, user_id: int) -> CommunityMember:
        member = await self.ensure_member(community_id, user_id)
        if member.role not in {CommunityRole.OWNER, CommunityRole.ADMIN}:
            raise ForbiddenError("Insufficient community permissions")
        return member

    async def list_my_communities(self, user_id: int) -> list[Community]:
        return await self.repo.list_for_user(user_id)

    async def create_community(self, user_id: int, data: CommunityCreateRequest) -> Community:
        existing = await self.repo.get_by_slug(data.slug)
        if existing is not None:
            raise ConflictError("Community with this slug already exists")

        community = await self.repo.create_community(
            slug=data.slug,
            name=data.name.strip(),
            description=data.description.strip() if data.description else None,
            default_recipient=data.default_recipient.strip() if data.default_recipient else None,
        )
        await self.repo.add_member(
            community_id=community.id,
            user_id=user_id,
            role=CommunityRole.OWNER,
        )
        await self.session.commit()
        await self.session.refresh(community)
        return community

    async def update_community(
        self,
        community_id: int,
        user_id: int,
        data: CommunityUpdateRequest,
    ) -> Community:
        community = await self.get_community_or_404(community_id)
        await self.ensure_manager(community_id, user_id)

        if data.name is not None:
            community.name = data.name.strip()
        if data.description is not None:
            community.description = data.description.strip() or None
        if data.default_recipient is not None:
            community.default_recipient = data.default_recipient.strip() or None
        if data.is_active is not None:
            community.is_active = data.is_active

        await self.session.commit()
        await self.session.refresh(community)
        return community

    async def join_community(self, community_id: int, user_id: int) -> CommunityMember:
        community = await self.get_community_or_404(community_id)
        if not community.is_active:
            raise ForbiddenError("Community is inactive")

        existing = await self.repo.get_member(community_id, user_id)
        if existing is not None:
            return existing

        member = await self.repo.add_member(
            community_id=community_id,
            user_id=user_id,
            role=CommunityRole.MEMBER,
        )
        await self.session.commit()
        await self.session.refresh(member)
        return member

    async def list_members(self, community_id: int, user_id: int) -> list[CommunityMember]:
        await self.ensure_member(community_id, user_id)
        return await self.repo.list_members(community_id)