from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.session import get_db_session
from backend.app.domains.communities.router import get_current_tg_user_id
from backend.app.domains.venues.schemas import (
    VenueCreateRequest,
    VenueResponse,
    VenueUpdateRequest,
)
from backend.app.domains.venues.service import VenuesService

router = APIRouter(
    prefix="/communities/{community_id}/venues",
    tags=["venues"],
)


@router.get("", response_model=list[VenueResponse])
async def list_venues(
    community_id: UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[VenueResponse]:
    service = VenuesService(session)
    venues = await service.list_venues(tg_user_id=tg_user_id, community_id=community_id)
    return [VenueResponse.model_validate(v) for v in venues]


@router.post("", response_model=VenueResponse, status_code=status.HTTP_201_CREATED)
async def create_venue(
    community_id: UUID,
    payload: VenueCreateRequest,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> VenueResponse:
    service = VenuesService(session)
    venue = await service.create_venue(
        tg_user_id=tg_user_id,
        community_id=community_id,
        payload=payload,
    )
    return VenueResponse.model_validate(venue)


@router.patch("/{venue_id}", response_model=VenueResponse)
async def update_venue(
    community_id: UUID,
    venue_id: UUID,
    payload: VenueUpdateRequest,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> VenueResponse:
    service = VenuesService(session)
    venue = await service.update_venue(
        tg_user_id=tg_user_id,
        community_id=community_id,
        venue_id=venue_id,
        payload=payload,
    )
    return VenueResponse.model_validate(venue)


@router.delete("/{venue_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_venue(
    community_id: UUID,
    venue_id: UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = VenuesService(session)
    await service.delete_venue(
        tg_user_id=tg_user_id,
        community_id=community_id,
        venue_id=venue_id,
    )