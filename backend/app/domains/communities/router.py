from __future__ import annotations

from datetime import datetime, time
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.communities.schemas import (
    AccessibleCommunityResponse,
    CommunityCreateRequest,
    CommunityPresetResponse,
    CommunityPresetUpsertRequest,
    CommunityResponse,
    CommunityUpdateRequest,
)
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.schemas import GameResponse
from backend.app.domains.games.service import GamesService

router = APIRouter(prefix="/communities", tags=["communities"])


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


def _to_time(value: Any, fallback: time, field_name: str) -> time:
    if isinstance(value, time):
        return value
    if isinstance(value, datetime):
        return value.time()
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            return fallback
        parts = cleaned.split(":")
        if len(parts) == 2:
            cleaned = f"{cleaned}:00"
        try:
            return time.fromisoformat(cleaned)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid time format for {field_name}",
            ) from exc
    return fallback


def _normalize_payload_times(payload: CommunityPresetUpsertRequest) -> CommunityPresetUpsertRequest:
    return payload.model_copy(
        update={
            "default_start_time": _to_time(
                payload.default_start_time,
                time(19, 0),
                "default_start_time",
            ),
            "default_end_time": _to_time(
                payload.default_end_time,
                time(22, 0),
                "default_end_time",
            ),
        }
    )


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


@router.get("/{community_id}/games", response_model=list[GameResponse])
async def list_community_games(
    community_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[GameResponse]:
    service = GamesService(session, bot=_get_bot(request))
    return await service.list_community_games(
        community_id=community_id,
        tg_user_id=tg_user_id,
    )


@router.get("/{community_id}/presets/default", response_model=CommunityPresetResponse)
async def get_default_community_preset(
    community_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityPresetResponse:
    service = CommunitiesService(session, bot=_get_bot(request))
    return await service.get_default_preset(community_id, tg_user_id)


@router.put("/{community_id}/presets/default", response_model=CommunityPresetResponse)
async def upsert_default_community_preset(
    community_id: UUID,
    payload: CommunityPresetUpsertRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> CommunityPresetResponse:
    _ = idempotency_key
    service = CommunitiesService(session, bot=_get_bot(request))
    return await service.upsert_default_preset(
        community_id,
        tg_user_id,
        _normalize_payload_times(payload),
    )


@router.get("/{community_id}/presets", response_model=list[CommunityPresetResponse])
async def list_community_presets(
    community_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[CommunityPresetResponse]:
    service = CommunitiesService(session, bot=_get_bot(request))
    return await service.list_presets(community_id, tg_user_id)


@router.post(
    "/{community_id}/presets",
    response_model=CommunityPresetResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_community_preset(
    community_id: UUID,
    payload: CommunityPresetUpsertRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> CommunityPresetResponse:
    _ = idempotency_key
    service = CommunitiesService(session, bot=_get_bot(request))
    return await service.create_preset(community_id, tg_user_id, _normalize_payload_times(payload))


@router.patch("/{community_id}/presets/{preset_id}", response_model=CommunityPresetResponse)
async def update_community_preset(
    community_id: UUID,
    preset_id: UUID,
    payload: CommunityPresetUpsertRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> CommunityPresetResponse:
    _ = idempotency_key
    service = CommunitiesService(session, bot=_get_bot(request))
    return await service.update_preset(
        community_id,
        preset_id,
        tg_user_id,
        _normalize_payload_times(payload),
    )


@router.delete("/{community_id}/presets/{preset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_community_preset(
    community_id: UUID,
    preset_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    service = CommunitiesService(session, bot=_get_bot(request))
    await service.delete_preset(community_id, preset_id, tg_user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
