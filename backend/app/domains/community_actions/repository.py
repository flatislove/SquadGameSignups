from __future__ import annotations

import logging
import math
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.community_actions.models import (
    CommunityActionModel,
    CommunityReadModel,
)

logger = logging.getLogger(__name__)


def _normalize_title(value: str) -> str:
    return " ".join(value.strip().split())


def _normalize_points(value: float) -> float:
    if isinstance(value, bool) or not math.isfinite(float(value)):
        raise ValueError("points must be a finite number")
    return round(float(value), 4)


class CommunityActionsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def community_exists(self, community_id: UUID) -> bool:
        stmt = select(CommunityReadModel.id).where(CommunityReadModel.id == community_id)
        return (await self.session.execute(stmt)).scalar_one_or_none() is not None

    async def list_actions(self, community_id: UUID) -> list[CommunityActionModel]:
        stmt = (
            select(CommunityActionModel)
            .where(CommunityActionModel.community_id == community_id)
            .order_by(CommunityActionModel.created_at.asc(), CommunityActionModel.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def get_action(self, action_id: UUID) -> CommunityActionModel | None:
        stmt = select(CommunityActionModel).where(CommunityActionModel.id == action_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_action_by_community_and_title(
        self,
        community_id: UUID,
        title: str,
    ) -> CommunityActionModel | None:
        cleaned = _normalize_title(title)
        if not cleaned:
            return None
        stmt = select(CommunityActionModel).where(
            CommunityActionModel.community_id == community_id,
            CommunityActionModel.title == cleaned,
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def create_action(
        self,
        *,
        community_id: UUID,
        title: str,
        points: float,
    ) -> CommunityActionModel:
        cleaned_title = _normalize_title(title)
        normalized_points = _normalize_points(points)
        existing = await self.get_action_by_community_and_title(community_id, cleaned_title)
        if existing is not None:
            return existing

        action = CommunityActionModel(
            id=uuid4(),
            community_id=community_id,
            title=cleaned_title,
            points=normalized_points,
        )
        try:
            async with self.session.begin_nested():
                self.session.add(action)
                await self.session.flush()
            return action
        except IntegrityError:
            logger.debug(
                "Duplicate community action title=%r for community_id=%s; reloading",
                cleaned_title,
                community_id,
            )
            reloaded = await self.get_action_by_community_and_title(community_id, cleaned_title)
            if reloaded is not None:
                return reloaded
            raise

    async def update_action(
        self,
        action: CommunityActionModel,
        *,
        title: str | None = None,
        points: float | None = None,
    ) -> CommunityActionModel:
        if title is not None:
            action.title = _normalize_title(title)
        if points is not None:
            action.points = _normalize_points(points)
        async with self.session.begin_nested():
            await self.session.flush()
        return action

    async def delete_action(self, action: CommunityActionModel) -> None:
        async with self.session.begin_nested():
            await self.session.delete(action)
            await self.session.flush()
