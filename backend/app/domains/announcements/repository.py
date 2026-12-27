from __future__ import annotations

from datetime import datetime, timezone
import logging
from typing import Any, Literal
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from backend.app.core.time import utc_now
from backend.app.domains.announcements.models import Announcement, AnnouncementStatus
from backend.app.domains.communities.models import Community
from backend.app.domains.games.models import Game

logger = logging.getLogger(__name__)

PublishMode = Literal["immediate", "now", "scheduled"]

_ALLOWED_PUBLISH_MODES = frozenset({"immediate", "scheduled"})
_ALLOWED_STATUSES = frozenset({"draft", "scheduled", "published", "cancelled"})


def _normalize_publish_mode(publish_mode: PublishMode | str | None) -> str:
    if publish_mode is None:
        return "immediate"
    cleaned = str(publish_mode).strip().lower()
    if cleaned == "now":
        return "immediate"
    if cleaned in _ALLOWED_PUBLISH_MODES:
        return cleaned
    return "immediate"


def _normalize_status(status: str | None, *, publish_mode: str) -> str:
    if status is not None and status.strip():
        cleaned = status.strip().lower()
        if cleaned in _ALLOWED_STATUSES:
            return cleaned
    return (
        AnnouncementStatus.SCHEDULED.value
        if publish_mode == "scheduled"
        else AnnouncementStatus.PUBLISHED.value
    )


def _normalize_publish_at(value: object | None) -> object | None:
    if isinstance(value, datetime) and value.tzinfo is not None:
        return value.astimezone(timezone.utc)
    return value


class AnnouncementsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_by_community(self, community_id: UUID) -> list[Announcement]:
        stmt = (
            select(Announcement)
            .select_from(Announcement)
            .join(Game, Game.id == Announcement.game_id)
            .where(Game.community_id == community_id)
            .order_by(Announcement.created_at.desc(), Announcement.id.desc())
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
        if target_chat_id is not None and int(target_chat_id) != 0:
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
        if chat_id is None or int(chat_id) == 0:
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
        title: str = "",
        body: str = "",
        publish_at: object | None = None,
        published_messages: list[dict[str, Any]] | None = None,
    ) -> Announcement:
        if game_id is None:
            raise ValueError("game_id is required to create an announcement")

        now = utc_now()
        resolved_target_chat_id = await self._resolve_target_chat_id(
            game_id=game_id,
            community_id=community_id,
            target_chat_id=target_chat_id,
        )
        resolved_author_id = (
            created_by_user_id if created_by_user_id is not None else author_user_id
        )
        normalized_publish_mode = _normalize_publish_mode(publish_mode)
        normalized_status = _normalize_status(status, publish_mode=normalized_publish_mode)
        normalized_published_messages = (
            [dict(item) for item in published_messages if isinstance(item, dict)]
            if published_messages is not None
            else ([] if hasattr(Announcement, "published_messages") else None)
        )

        fields: dict[str, object] = {
            "id": uuid4(),
            "game_id": game_id,
            "target_chat_id": resolved_target_chat_id,
            "status": normalized_status,
            "publish_mode": normalized_publish_mode,
            "published_messages": normalized_published_messages,
            "created_by_user_id": resolved_author_id,
            "created_at": now,
            "updated_at": now,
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

    async def update_announcement(self, item: Announcement, **values: object) -> Announcement:
        merged = dict(values)
        if "publish_mode" in merged and merged["publish_mode"] is not None:
            merged["publish_mode"] = _normalize_publish_mode(str(merged["publish_mode"]))
        if "status" in merged and merged["status"] is not None:
            mode_val = str(merged.get("publish_mode") or item.publish_mode or "immediate")
            merged["status"] = _normalize_status(str(merged["status"]), publish_mode=mode_val)
        if "publish_at" in merged:
            merged["publish_at"] = _normalize_publish_at(merged["publish_at"])
        if "published_messages" in merged and merged["published_messages"] is not None:
            raw_msgs = merged["published_messages"]
            if isinstance(raw_msgs, list):
                merged["published_messages"] = [
                    dict(m) for m in raw_msgs if isinstance(m, dict)
                ]
        if "updated_at" not in merged and hasattr(item, "updated_at"):
            merged["updated_at"] = utc_now()

        for key, value in merged.items():
            if hasattr(item, key):
                setattr(item, key, value)
                if key == "published_messages":
                    flag_modified(item, "published_messages")
        await self.session.flush()
        return item
