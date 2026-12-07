from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.session import get_db_session
from backend.app.domains.community_actions.schemas import (
    CommunityActionCreate,
    CommunityActionResponse,
    CommunityActionUpdate,
)
from backend.app.domains.community_actions.service import CommunityActionsService

router = APIRouter(prefix="/community-actions", tags=["community-actions"])


@router.get("", response_model=list[CommunityActionResponse])
async def list_community_actions(
    community_id: UUID = Query(...),
    session: AsyncSession = Depends(get_db_session),
) -> list[CommunityActionResponse]:
    service = CommunityActionsService(session)
    return await service.list_actions(community_id)


@router.post("", response_model=CommunityActionResponse, status_code=status.HTTP_201_CREATED)
async def create_community_action(
    payload: CommunityActionCreate,
    session: AsyncSession = Depends(get_db_session),
) -> CommunityActionResponse:
    service = CommunityActionsService(session)
    return await service.create_action(payload)


@router.patch("/{action_id}", response_model=CommunityActionResponse)
async def update_community_action(
    action_id: UUID,
    payload: CommunityActionUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> CommunityActionResponse:
    service = CommunityActionsService(session)
    return await service.update_action(action_id, payload)


@router.delete("/{action_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_community_action(
    action_id: UUID,
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = CommunityActionsService(session)
    await service.delete_action(action_id)