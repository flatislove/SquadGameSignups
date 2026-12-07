from __future__ import annotations

import asyncio
from uuid import UUID

from aiogram import Bot
from aiogram.exceptions import TelegramBadRequest, TelegramForbiddenError
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.models import Community, CommunityRole
from backend.app.domains.communities.repository import CommunitiesRepository
from backend.app.domains.communities.schemas import (
    AccessibleCommunityResponse,
    CommunityCreateRequest,
    CommunityResponse,
    CommunityUpdateRequest,
    TelegramGroupUpsertIn,
)
from backend.app.domains.players.models import Player


def _map_member_role(member: object) -> CommunityRole | None:
    status = getattr(member, "status", None)
    if status == "creator":
        return CommunityRole.CREATOR
    if status == "administrator":
        return CommunityRole.ADMINISTRATOR
    if status == "member":
        return CommunityRole.MEMBER
    if status == "restricted":
        is_member = getattr(member, "is_member", True)
        return CommunityRole.MEMBER if is_member is not False else None
    return None


class CommunitiesService:
    def __init__(self, session: AsyncSession, bot: Bot | None = None) -> None:
        self.session = session
        self.repo = CommunitiesRepository(session)
        self.bot = bot

    async def get_community_or_404(self, community_id: UUID) -> Community:
        community = await self.repo.get_by_id(community_id)
        if community is None:
            raise NotFoundError("Community not found")
        return community

    async def _resolve_member_role(
        self,
        bot_client: Bot,
        community: Community,
        tg_user_id: int,
    ) -> CommunityRole | None:
        try:
            member = await bot_client.get_chat_member(
                chat_id=community.chat_id,
                user_id=tg_user_id,
            )
        except (TelegramForbiddenError, TelegramBadRequest):
            return None
        return _map_member_role(member)

    async def _sync_player_role_if_exists(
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

    async def ensure_member(self, community_id: UUID, tg_user_id: int) -> CommunityRole:
        community = await self.get_community_or_404(community_id)
        if not community.is_active:
            raise ForbiddenError("Community is inactive")

        if self.bot is not None:
            role = await self._resolve_member_role(self.bot, community, tg_user_id)
        else:
            async with Bot(token=settings.bot_token) as bot_client:
                role = await self._resolve_member_role(bot_client, community, tg_user_id)

        if role is None:
            raise ForbiddenError("User is not a member of this community")

        await self._sync_player_role_if_exists(community.id, tg_user_id, role)
        return role

    async def ensure_manager(self, community_id: UUID, tg_user_id: int) -> CommunityRole:
        role = await self.ensure_member(community_id, tg_user_id)
        if role not in {CommunityRole.CREATOR, CommunityRole.ADMINISTRATOR}:
            raise ForbiddenError("Insufficient community permissions")
        return role

    async def get_accessible_community_or_404(
        self,
        community_id: UUID,
        tg_user_id: int,
    ) -> AccessibleCommunityResponse:
        community = await self.get_community_or_404(community_id)
        role = await self.ensure_member(community_id, tg_user_id)
        await self.session.commit()
        base = CommunityResponse.model_validate(community)
        return AccessibleCommunityResponse(**base.model_dump(), role=role)

    async def list_my_communities(self, tg_user_id: int) -> list[AccessibleCommunityResponse]:
        communities = await self.repo.list_active()
        if not communities:
            return []

        semaphore = asyncio.Semaphore(8)

        async def _check(
            bot_client: Bot,
            comm: Community,
        ) -> AccessibleCommunityResponse | None:
            async with semaphore:
                role = await self._resolve_member_role(bot_client, comm, tg_user_id)
                if role is None:
                    return None
                await self._sync_player_role_if_exists(comm.id, tg_user_id, role)
                base = CommunityResponse.model_validate(comm)
                return AccessibleCommunityResponse(**base.model_dump(), role=role)

        if self.bot is not None:
            results = await asyncio.gather(*(_check(self.bot, c) for c in communities))
        else:
            async with Bot(token=settings.bot_token) as bot_client:
                results = await asyncio.gather(*(_check(bot_client, c) for c in communities))

        await self.session.commit()
        return [item for item in results if item is not None]

    async def create_community(
        self,
        tg_user_id: int,
        data: CommunityCreateRequest,
    ) -> Community:
        _ = tg_user_id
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
            game_day_weekday=data.game_day_weekday,
            settings=data.settings,
        )
        await self.session.commit()
        await self.session.refresh(community)
        return community

    async def update_community(
        self,
        tg_user_id: int,
        community_id: UUID,
        data: CommunityUpdateRequest,
    ) -> Community:
        community = await self.get_community_or_404(community_id)
        await self.ensure_manager(community_id, tg_user_id)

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
        if data.game_day_weekday is not None:
            community.game_day_weekday = data.game_day_weekday
        if data.settings is not None:
            community.settings = data.settings

        await self.session.commit()
        await self.session.refresh(community)
        return community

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