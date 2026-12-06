from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.session import get_db_session
from backend.app.domains.announcements.schemas import (
    AnnouncementCreateRequest,
    AnnouncementResponse,
)
from backend.app.domains.announcements.service import AnnouncementsService
from backend.app.domains.auth.models import User
from backend.app.domains.auth.router import get_current_user

router = APIRouter(prefix="/announcements", tags=["announcements"])


@router.get("/community/{community_id}", response_model=list[AnnouncementResponse])
async def list_community_announcements(
    community_id: int,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[AnnouncementResponse]:
    service = AnnouncementsService(session)
    items = await service.list_announcements(community_id, current_user.id)
    return [AnnouncementResponse.model_validate(item) for item in items]


@router.post("", response_model=AnnouncementResponse, status_code=status.HTTP_201_CREATED)
async def create_announcement(
    payload: AnnouncementCreateRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> AnnouncementResponse:
    service = AnnouncementsService(session)
    item = await service.create_announcement(current_user.id, payload)
    return AnnouncementResponse.model_validate(item)