from datetime import datetime, timezone
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.community_actions.models import (
    CommunityActionModel,
    CommunityReadModel,
)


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

    async def create_action(
        self,
        *,
        community_id: UUID,
        title: str,
        points: float,
    ) -> CommunityActionModel:
        action = CommunityActionModel(
            id=uuid4(),
            community_id=community_id,
            title=title.strip(),
            points=points,
            created_at=datetime.now(timezone.utc),
        )
        self.session.add(action)
        await self.session.flush()
        return action

    async def update_action(
        self,
        action: CommunityActionModel,
        *,
        title: str | None = None,
        points: float | None = None,
    ) -> CommunityActionModel:
        if title is not None:
            action.title = title.strip()
        if points is not None:
            action.points = points
        await self.session.flush()
        return action

    async def delete_action(self, action: CommunityActionModel) -> None:
        await self.session.delete(action)
        await self.session.flush()