from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.community_actions.schemas import (
    CommunityActionCreate,
    CommunityActionResponse,
    CommunityActionUpdate,
)
from backend.app.domains.community_actions.service import CommunityActionsService

router = APIRouter(tags=["community-actions"])


async def _ensure_community_access(
    session: AsyncSession,
    community_id: UUID,
    tg_user_id: int,
) -> None:
    communities_service = CommunitiesService(session)
    await communities_service.ensure_member(community_id, tg_user_id)


@router.get(
    "/community-actions",
    response_model=list[CommunityActionResponse],
)
async def list_community_actions(
    community_id: UUID = Query(...),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[CommunityActionResponse]:
    await _ensure_community_access(session, community_id, tg_user_id)
    service = CommunityActionsService(session)
    return await service.list_actions(community_id)


@router.get(
    "/communities/{community_id}/actions",
    response_model=list[CommunityActionResponse],
)
async def list_community_actions_by_community(
    community_id: UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[CommunityActionResponse]:
    await _ensure_community_access(session, community_id, tg_user_id)
    service = CommunityActionsService(session)
    return await service.list_actions(community_id)


@router.post(
    "/community-actions",
    response_model=CommunityActionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_community_action(
    payload: CommunityActionCreate,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityActionResponse:
    await _ensure_community_access(session, payload.community_id, tg_user_id)
    service = CommunityActionsService(session)
    return await service.create_action(payload)


@router.patch(
    "/community-actions/{action_id}",
    response_model=CommunityActionResponse,
)
async def update_community_action(
    action_id: UUID,
    payload: CommunityActionUpdate,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityActionResponse:
    service = CommunityActionsService(session)
    return await service.update_action(
        action_id,
        payload,
        actor_tg_user_id=tg_user_id,
    )


@router.delete(
    "/community-actions/{action_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_community_action(
    action_id: UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = CommunityActionsService(session)
    await service.delete_action(
        action_id,
        actor_tg_user_id=tg_user_id,
    )
