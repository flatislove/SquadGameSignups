from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.models import Community, CommunityMember, CommunityRole
from backend.app.domains.communities.repository import CommunitiesRepository
from backend.app.domains.communities.schemas import (
    CommunityCreateRequest,
    CommunityUpdateRequest,
    TelegramGroupUpsertIn,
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
        existing = await self.repo.get_by_chat_id(data.chat_id)
        if existing is not None:
            raise ConflictError("Community with this chat_id already exists")

        community = await self.repo.create_community(
            chat_id=data.chat_id,
            title=data.title.strip(),
            chat_type=data.chat_type.strip(),
            default_player_limit=data.default_player_limit,
            default_start_time=data.default_start_time,
            default_venue_id=data.default_venue_id,
            scoreboard_enabled=data.scoreboard_enabled,
            game_day_weekday=data.game_day_weekday,
            settings=data.settings,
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
        user_id: int,
        community_id: int,
        data: CommunityUpdateRequest,
    ) -> Community:
        community = await self.get_community_or_404(community_id)
        await self.ensure_manager(community_id, user_id)

        if data.title is not None:
            community.title = data.title.strip()
        if data.is_active is not None:
            community.is_active = data.is_active
        if data.default_player_limit is not None:
            community.default_player_limit = data.default_player_limit
        if data.default_start_time is not None:
            community.default_start_time = data.default_start_time
        if data.default_venue_id is not None:
            community.default_venue_id = data.default_venue_id
        if data.scoreboard_enabled is not None:
            community.scoreboard_enabled = data.scoreboard_enabled
        if data.game_day_weekday is not None:
            community.game_day_weekday = data.game_day_weekday
        if data.settings is not None:
            community.settings = data.settings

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

    async def upsert_from_telegram_chat(self, data: TelegramGroupUpsertIn) -> Community:
        title = data.title.strip() or f"Chat {data.telegram_chat_id}"

        community = await self.repo.get_by_chat_id(data.telegram_chat_id)
        if community is None:
            community = await self.repo.create_community(
                chat_id=data.telegram_chat_id,
                title=title,
                chat_type=data.chat_type,
                is_active=True,
            )
        else:
            community = await self.repo.update_telegram_chat(
                community,
                title=title,
                chat_type=data.chat_type,
                is_active=True,
            )

        await self.session.flush()
        await self.session.refresh(community)
        return community