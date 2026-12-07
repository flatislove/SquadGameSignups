from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.community_actions.repository import CommunityActionsRepository
from backend.app.domains.community_actions.schemas import (
    CommunityActionCreate,
    CommunityActionResponse,
    CommunityActionUpdate,
)


class CommunityActionsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = CommunityActionsRepository(session)

    async def list_actions(self, community_id: UUID) -> list[CommunityActionResponse]:
        items = await self.repo.list_actions(community_id)
        return [CommunityActionResponse.model_validate(item) for item in items]

    async def create_action(self, payload: CommunityActionCreate) -> CommunityActionResponse:
        if not await self.repo.community_exists(payload.community_id):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Группа не найдена",
            )

        title = payload.title.strip()
        if not title:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Название активности не может быть пустым",
            )

        action = await self.repo.create_action(
            community_id=payload.community_id,
            title=title,
            points=payload.points,
        )
        await self.session.commit()
        return CommunityActionResponse.model_validate(action)

    async def update_action(
        self,
        action_id: UUID,
        payload: CommunityActionUpdate,
    ) -> CommunityActionResponse:
        action = await self.repo.get_action(action_id)
        if not action:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Активность не найдена",
            )

        title: str | None = None
        if payload.title is not None:
            cleaned = payload.title.strip()
            if not cleaned:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Название активности не может быть пустым",
                )
            title = cleaned

        updated = await self.repo.update_action(
            action,
            title=title,
            points=payload.points,
        )
        await self.session.commit()
        return CommunityActionResponse.model_validate(updated)

    async def delete_action(self, action_id: UUID) -> None:
        action = await self.repo.get_action(action_id)
        if not action:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Активность не найдена",
            )

        await self.repo.delete_action(action)
        await self.session.commit()