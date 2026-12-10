from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.participants.schemas import (
    ParticipantCreateRequest,
    ParticipantResponse,
    ParticipantUpdateRequest,
)
from backend.app.domains.participants.service import ParticipantsService

router = APIRouter(
    prefix="/communities/{community_id}/participants",
    tags=["participants"],
)


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


@router.get("", response_model=list[ParticipantResponse])
async def list_participants(
    community_id: UUID,
    request: Request,
    include_inactive: bool = Query(default=False),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[ParticipantResponse]:
    service = ParticipantsService(session, bot=_get_bot(request))
    items = await service.list_participants(
        tg_user_id=tg_user_id,
        community_id=community_id,
        include_inactive=include_inactive,
    )
    return [ParticipantResponse.model_validate(item) for item in items]


@router.post(
    "",
    response_model=ParticipantResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_participant(
    community_id: UUID,
    payload: ParticipantCreateRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> ParticipantResponse:
    service = ParticipantsService(session, bot=_get_bot(request))
    item = await service.create_participant(
        tg_user_id=tg_user_id,
        community_id=community_id,
        payload=payload,
    )
    return ParticipantResponse.model_validate(item)


@router.patch("/{participant_id}", response_model=ParticipantResponse)
async def update_participant(
    community_id: UUID,
    participant_id: UUID,
    payload: ParticipantUpdateRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> ParticipantResponse:
    service = ParticipantsService(session, bot=_get_bot(request))
    item = await service.update_participant(
        tg_user_id=tg_user_id,
        community_id=community_id,
        participant_id=participant_id,
        payload=payload,
    )
    return ParticipantResponse.model_validate(item)


@router.delete("/{participant_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_participant(
    community_id: UUID,
    participant_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = ParticipantsService(session, bot=_get_bot(request))
    await service.delete_participant(
        tg_user_id=tg_user_id,
        community_id=community_id,
        participant_id=participant_id,
    )
