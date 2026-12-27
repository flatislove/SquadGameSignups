from __future__ import annotations

import inspect
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.announcements.schemas import (
    AnnouncementCreateRequest,
    AnnouncementResponse,
    AnnouncementUpdateRequest,
)
from backend.app.domains.announcements.service import AnnouncementsService

router = APIRouter(prefix="/announcements", tags=["announcements"])


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


@router.get("/community/{community_id}", response_model=list[AnnouncementResponse])
async def list_community_announcements(
    community_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[AnnouncementResponse]:
    service = AnnouncementsService(session, bot=_get_bot(request))
    return await service.list_announcements(community_id, tg_user_id)


@router.post("", response_model=AnnouncementResponse, status_code=status.HTTP_201_CREATED)
async def create_announcement(
    payload: AnnouncementCreateRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> AnnouncementResponse:
    service = AnnouncementsService(session, bot=_get_bot(request))
    params = inspect.signature(service.create_announcement).parameters
    if "idempotency_key" in params:
        return await service.create_announcement(
            tg_user_id,
            payload,
            idempotency_key=idempotency_key,
        )
    return await service.create_announcement(tg_user_id, payload)


@router.patch("/{announcement_id}", response_model=AnnouncementResponse)
async def update_announcement(
    announcement_id: UUID,
    payload: AnnouncementUpdateRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> AnnouncementResponse:
    service = AnnouncementsService(session, bot=_get_bot(request))
    return await service.update_announcement(announcement_id, tg_user_id, payload)
