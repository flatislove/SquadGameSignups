from __future__ import annotations

import re

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.auth.models import User
from backend.app.domains.communities.models import Community, CommunityMember, CommunityRole
from backend.app.domains.communities.repository import CommunitiesRepository
from backend.app.domains.communities.schemas import (
    CommunityCreateRequest,
    CommunityUpdateRequest,
    TelegramGroupUpsertIn,
)

_TELEGRAM_ID_ATTR_CANDIDATES = ("telegram_id", "tg_id", "telegram_user_id", "tg_user_id")


def _slugify_title(title: str, fallback_seed: int) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "-", title.strip().lower()).strip("-")
    base = cleaned[:48] if cleaned else f"chat-{abs(fallback_seed)}"
    return f"{base}-{abs(fallback_seed) % 10000}"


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

    async def _find_user_by_telegram_id(self, telegram_id: int | None) -> User | None:
        if telegram_id is None:
            return None
        for attr in _TELEGRAM_ID_ATTR_CANDIDATES:
            column = getattr(User, attr, None)
            if column is not None:
                stmt = select(User).where(column == telegram_id)
                result = await self.session.execute(stmt)
                return result.scalar_one_or_none()
        return None

    async def _generate_unique_slug(self, title: str, chat_id: int) -> str:
        candidate = _slugify_title(title, chat_id)
        if await self.repo.get_by_slug(candidate) is None:
            return candidate
        return f"tg-{abs(chat_id)}"[:64]

    async def upsert_from_telegram_chat(self, data: TelegramGroupUpsertIn) -> Community:
        title = data.title.strip() or f"Chat {data.telegram_chat_id}"
        actor_user = await self._find_user_by_telegram_id(data.added_by_telegram_id)
        actor_user_id = actor_user.id if actor_user is not None else None

        community = await self.repo.get_by_chat_id(data.telegram_chat_id)
        if community is None:
            slug = await self._generate_unique_slug(title, data.telegram_chat_id)
            community = await self.repo.create_community(
                slug=slug,
                name=title,
                description=None,
                default_recipient=None,
                chat_id=data.telegram_chat_id,
                chat_type=data.chat_type,
                owner_user_id=actor_user_id,
            )
        else:
            community = await self.repo.update_telegram_chat(
                community,
                title=title,
                chat_type=data.chat_type,
                is_active=True,
                owner_user_id=actor_user_id,
            )

        if actor_user_id is not None:
            existing_member = await self.repo.get_member(community.id, actor_user_id)
            desired_role = (
                CommunityRole.OWNER
                if community.owner_user_id == actor_user_id
                else CommunityRole.ADMIN
            )
            if existing_member is None:
                await self.repo.add_member(
                    community_id=community.id,
                    user_id=actor_user_id,
                    role=desired_role,
                )

        await self.session.flush()
        await self.session.refresh(community)
        return community