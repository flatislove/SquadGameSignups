from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import UnauthorizedError
from backend.app.db.session import get_db_session
from backend.app.domains.auth.service import AuthService
from backend.app.domains.communities.schemas import (
    AccessibleCommunityResponse,
    CommunityCreateRequest,
    CommunityResponse,
    CommunityUpdateRequest,
)
from backend.app.domains.communities.service import CommunitiesService

router = APIRouter(prefix="/communities", tags=["communities"])


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise UnauthorizedError("Missing Authorization header")
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise UnauthorizedError("Invalid Authorization header format")
    return parts[1].strip()


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


async def get_current_tg_user_id(
    authorization: str | None = Header(default=None),
) -> int:
    token = _extract_bearer_token(authorization)
    return await AuthService().get_current_tg_user_id(token)


@router.get("", response_model=list[AccessibleCommunityResponse])
async def list_my_communities(
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[AccessibleCommunityResponse]:
    service = CommunitiesService(session, bot=_get_bot(request))
    return await service.list_my_communities(tg_user_id)


@router.post("", response_model=CommunityResponse, status_code=status.HTTP_201_CREATED)
async def create_community(
    payload: CommunityCreateRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityResponse:
    service = CommunitiesService(session, bot=_get_bot(request))
    community = await service.create_community(tg_user_id, payload)
    return CommunityResponse.model_validate(community)


@router.get("/{community_id}", response_model=AccessibleCommunityResponse)
async def get_community(
    community_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> AccessibleCommunityResponse:
    service = CommunitiesService(session, bot=_get_bot(request))
    return await service.get_accessible_community_or_404(community_id, tg_user_id)


@router.patch("/{community_id}", response_model=CommunityResponse)
async def update_community(
    community_id: UUID,
    payload: CommunityUpdateRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityResponse:
    service = CommunitiesService(session, bot=_get_bot(request))
    community = await service.update_community(tg_user_id, community_id, payload)
    return CommunityResponse.model_validate(community)