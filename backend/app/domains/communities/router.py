from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.session import get_db_session
from backend.app.domains.auth.models import User
from backend.app.domains.auth.router import get_current_user
from backend.app.domains.communities.schemas import (
    CommunityCreateRequest,
    CommunityMemberResponse,
    CommunityResponse,
    CommunityUpdateRequest,
)
from backend.app.domains.communities.service import CommunitiesService

router = APIRouter(prefix="/communities", tags=["communities"])


@router.get("", response_model=list[CommunityResponse])
async def list_my_communities(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[CommunityResponse]:
    service = CommunitiesService(session)
    items = await service.list_my_communities(current_user.id)
    return [CommunityResponse.model_validate(item) for item in items]


@router.post("", response_model=CommunityResponse, status_code=status.HTTP_201_CREATED)
async def create_community(
    payload: CommunityCreateRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityResponse:
    service = CommunitiesService(session)
    community = await service.create_community(current_user.id, payload)
    return CommunityResponse.model_validate(community)


@router.get("/{community_id}", response_model=CommunityResponse)
async def get_community(
    community_id: int,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityResponse:
    service = CommunitiesService(session)
    await service.ensure_member(community_id, current_user.id)
    community = await service.get_community_or_404(community_id)
    return CommunityResponse.model_validate(community)


@router.patch("/{community_id}", response_model=CommunityResponse)
async def update_community(
    community_id: int,
    payload: CommunityUpdateRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityResponse:
    service = CommunitiesService(session)
    community = await service.update_community(current_user.id, community_id, payload)
    return CommunityResponse.model_validate(community)


@router.post("/{community_id}/join", response_model=CommunityMemberResponse)
async def join_community(
    community_id: int,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityMemberResponse:
    service = CommunitiesService(session)
    member = await service.join_community(community_id, current_user.id)
    return CommunityMemberResponse.model_validate(member)


@router.get("/{community_id}/members", response_model=list[CommunityMemberResponse])
async def list_community_members(
    community_id: int,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[CommunityMemberResponse]:
    service = CommunitiesService(session)
    members = await service.list_members(community_id, current_user.id)
    return [CommunityMemberResponse.model_validate(m) for m in members]