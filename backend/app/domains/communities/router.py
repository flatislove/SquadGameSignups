from __future__ import annotations

import json
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request, Response, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.core.errors import NotFoundError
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
from backend.app.domains.games.presets import (
    _PRESET_COLUMNS,
    _normalize_preset_row,
    load_presets_by_community,
)
from backend.app.domains.games.schemas import GameResponse
from backend.app.domains.games.service import GamesService

router = APIRouter(prefix="/communities", tags=["communities"])


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


def _preset_params(
    community_id: UUID,
    payload: CommunityPresetUpsertRequest,
    preset_id: UUID | None = None,
) -> dict[str, Any]:
    raw = payload.model_dump()
    settings_dict = dict(raw.get("settings") or {})
    if raw.get("use_scoreboard") is not None:
        settings_dict["use_scoreboard"] = bool(raw["use_scoreboard"])

    params: dict[str, Any] = {
        "community_id": community_id,
        "name": str(raw.get("name") or "Основной пресет").strip() or "Основной пресет",
        "default_player_limit": int(raw.get("default_player_limit") or 18),
        "default_entry_fee": raw.get("default_entry_fee") if raw.get("default_entry_fee") is not None else 0,
        "default_start_time": str(raw.get("default_start_time") or "19:00").strip(),
        "default_end_time": str(raw.get("default_end_time") or "22:00").strip(),
        "default_venue_id": raw.get("default_venue_id"),
        "game_day_weekday": raw.get("game_day_weekday"),
        "organizer_name": str(raw.get("organizer_name") or "").strip(),
        "payment_details": str(raw.get("payment_details") or "").strip(),
        "settings": json.dumps(settings_dict),
        "is_default": bool(raw.get("is_default", False)),
    }
    if preset_id is not None:
        params["preset_id"] = preset_id
    return params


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


@router.get("/{community_id}/presets", response_model=list[CommunityPresetResponse])
async def list_community_presets(
    community_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[CommunityPresetResponse]:
    service = CommunitiesService(session, bot=_get_bot(request))
    await service.ensure_member(community_id, tg_user_id)
    presets_by_id, _ = await load_presets_by_community(session, [community_id])
    return [
        CommunityPresetResponse.model_validate(item)
        for item in presets_by_id.values()
        if item.get("community_id") == community_id
    ]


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
    await service.get_community_or_404(community_id)
    await service.ensure_manager(community_id, tg_user_id)

    params = _preset_params(community_id, payload)
    if params["is_default"]:
        await session.execute(
            text("UPDATE public.community_game_presets SET is_default = false WHERE community_id = :community_id"),
            {"community_id": community_id},
        )

    row = (
        await session.execute(
            text(
                f"""
                INSERT INTO public.community_game_presets (
                    community_id,
                    name,
                    default_player_limit,
                    default_entry_fee,
                    default_start_time,
                    default_end_time,
                    default_venue_id,
                    game_day_weekday,
                    organizer_name,
                    payment_details,
                    settings,
                    is_default
                )
                VALUES (
                    :community_id,
                    :name,
                    :default_player_limit,
                    :default_entry_fee,
                    CAST(:default_start_time AS time),
                    CAST(:default_end_time AS time),
                    :default_venue_id,
                    :game_day_weekday,
                    :organizer_name,
                    :payment_details,
                    CAST(:settings AS jsonb),
                    :is_default
                )
                RETURNING {_PRESET_COLUMNS}
                """
            ),
            params,
        )
    ).mappings().first()

    if row is None:
        raise NotFoundError("Failed to create preset")

    await session.commit()
    return CommunityPresetResponse.model_validate(_normalize_preset_row(dict(row)))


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
    await service.get_community_or_404(community_id)
    await service.ensure_manager(community_id, tg_user_id)

    params = _preset_params(community_id, payload, preset_id=preset_id)
    if params["is_default"]:
        await session.execute(
            text("UPDATE public.community_game_presets SET is_default = false WHERE community_id = :community_id"),
            {"community_id": community_id},
        )

    row = (
        await session.execute(
            text(
                f"""
                UPDATE public.community_game_presets
                SET
                    name = :name,
                    default_player_limit = :default_player_limit,
                    default_entry_fee = :default_entry_fee,
                    default_start_time = CAST(:default_start_time AS time),
                    default_end_time = CAST(:default_end_time AS time),
                    default_venue_id = :default_venue_id,
                    game_day_weekday = :game_day_weekday,
                    organizer_name = :organizer_name,
                    payment_details = :payment_details,
                    settings = CAST(:settings AS jsonb),
                    is_default = :is_default,
                    updated_at = timezone('utc'::text, now())
                WHERE id = :preset_id AND community_id = :community_id
                RETURNING {_PRESET_COLUMNS}
                """
            ),
            params,
        )
    ).mappings().first()

    if row is None:
        raise NotFoundError("Preset not found")

    await session.commit()
    return CommunityPresetResponse.model_validate(_normalize_preset_row(dict(row)))


@router.delete("/{community_id}/presets/{preset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_community_preset(
    community_id: UUID,
    preset_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    service = CommunitiesService(session, bot=_get_bot(request))
    await service.get_community_or_404(community_id)
    await service.ensure_manager(community_id, tg_user_id)

    result = await session.execute(
        text(
            """
            DELETE FROM public.community_game_presets
            WHERE id = :preset_id AND community_id = :community_id
            RETURNING id
            """
        ),
        {"preset_id": preset_id, "community_id": community_id},
    )
    deleted_id = result.scalar_one_or_none()
    if deleted_id is None:
        raise NotFoundError("Preset not found")

    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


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
    return await service.upsert_default_preset(community_id, tg_user_id, payload)
