from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.announcements.models import Announcement
from backend.app.domains.communities.models import Community
from backend.app.domains.games.models import Game

PublishMode = Literal["immediate", "now", "scheduled"]


class AnnouncementsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_by_community(self, community_id: UUID) -> list[Announcement]:
        stmt = (
            select(Announcement)
            .select_from(Announcement)
            .join(Game, Game.id == Announcement.game_id)
            .where(Game.community_id == community_id)
            .order_by(Announcement.created_at.desc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id(self, announcement_id: UUID) -> Announcement | None:
        stmt = select(Announcement).where(Announcement.id == announcement_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_game_id(self, game_id: UUID) -> Announcement | None:
        stmt = select(Announcement).where(Announcement.game_id == game_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def _resolve_target_chat_id(
        self,
        *,
        game_id: UUID,
        community_id: UUID | None = None,
        target_chat_id: int | None = None,
    ) -> int:
        if target_chat_id is not None:
            return int(target_chat_id)

        if community_id is not None:
            stmt = select(Community.chat_id).where(Community.id == community_id)
        else:
            stmt = (
                select(Community.chat_id)
                .select_from(Game)
                .join(Community, Community.id == Game.community_id)
                .where(Game.id == game_id)
            )
        result = await self.session.execute(stmt)
        chat_id = result.scalar_one_or_none()
        if chat_id is None:
            raise ValueError("target_chat_id is required to create an announcement")
        return int(chat_id)

    async def create_announcement(
        self,
        *,
        game_id: UUID,
        community_id: UUID | None = None,
        target_chat_id: int | None = None,
        author_user_id: UUID | None = None,
        created_by_user_id: UUID | None = None,
        status: str | None = None,
        publish_mode: PublishMode | str | None = None,
        published_messages: list[Any] | dict[str, Any] | None = None,
    ) -> Announcement:
        if game_id is None:
            raise ValueError("game_id is required to create an announcement")

        resolved_target_chat_id = await self._resolve_target_chat_id(
            game_id=game_id,
            community_id=community_id,
            target_chat_id=target_chat_id,
        )
        resolved_author_id = (
            created_by_user_id if created_by_user_id is not None else author_user_id
        )
        normalized_publish_mode = (
            "immediate" if publish_mode == "now" else publish_mode
        )
        normalized_published_messages = (
            published_messages
            if published_messages is not None
            else ([] if hasattr(Announcement, "published_messages") else None)
        )

        fields: dict[str, object] = {
            "game_id": game_id,
            "community_id": community_id,
            "target_chat_id": resolved_target_chat_id,
            "status": status,
            "publish_mode": normalized_publish_mode,
            "published_messages": normalized_published_messages,
            "created_by_user_id": resolved_author_id,
        }

        model_kwargs = {
            key: value
            for key, value in fields.items()
            if value is not None and hasattr(Announcement, key)
        }

        item = Announcement(**model_kwargs)
        self.session.add(item)
        await self.session.flush()
        return item
