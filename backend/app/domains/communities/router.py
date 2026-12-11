from __future__ import annotations

from datetime import time
from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.communities.models import CommunityGamePreset
from backend.app.domains.communities.schemas import (
    AccessibleCommunityResponse,
    CommunityCreateRequest,
    CommunityResponse,
    CommunityUpdateRequest,
)
from backend.app.domains.communities.service import CommunitiesService

router = APIRouter(prefix="/communities", tags=["communities"])


class DefaultPresetUpsertPayload(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: UUID | str | None = None
    community_id: UUID | str | None = None
    name: str = "Основной пресет"
    default_player_limit: int = Field(default=18, ge=1, le=100)
    default_entry_fee: float = Field(default=0, ge=0)
    default_start_time: time | str = "19:00"
    default_end_time: time | str = "22:00"
    game_day_weekday: int | None = Field(default=None, ge=0, le=6)
    organizer_name: str = ""
    payment_details: str = ""
    use_scoreboard: bool = False
    settings: dict[str, Any] = Field(default_factory=dict)
    is_default: bool = True


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


def _parse_time_value(value: time | str | None, fallback: time) -> time:
    if isinstance(value, time):
        return value
    if isinstance(value, str):
        cleaned = value.strip()
        if cleaned:
            parts = cleaned.split(":")
            try:
                hour = int(parts[0])
                minute = int(parts[1]) if len(parts) > 1 else 0
                second = int(float(parts[2])) if len(parts) > 2 else 0
                return time(hour=hour, minute=minute, second=second)
            except (ValueError, IndexError):
                return time.fromisoformat(cleaned[:8])
    return fallback


def _format_time_hhmm(value: time | str | None, fallback: str) -> str:
    if isinstance(value, time):
        return value.strftime("%H:%M")
    if isinstance(value, str) and value.strip():
        return value.strip()[:5]
    return fallback


def _serialize_fee(value: Decimal | float | int | None) -> float | int:
    if value is None:
        return 0
    dec = value if isinstance(value, Decimal) else Decimal(str(value))
    if dec == dec.to_integral_value():
        return int(dec)
    return float(dec)


def _serialize_preset(preset: CommunityGamePreset, community_id: UUID) -> dict[str, Any]:
    settings_data = dict(preset.settings or {})
    use_scoreboard = bool(
        preset.use_scoreboard if preset.use_scoreboard is not None else settings_data.get("use_scoreboard", False)
    )
    settings_data["use_scoreboard"] = use_scoreboard

    return {
        "id": str(preset.id),
        "community_id": str(community_id),
        "name": preset.name or "Основной пресет",
        "default_player_limit": preset.default_player_limit,
        "default_entry_fee": _serialize_fee(preset.default_entry_fee),
        "default_start_time": _format_time_hhmm(preset.default_start_time, "19:00"),
        "default_end_time": _format_time_hhmm(preset.default_end_time, "22:00"),
        "game_day_weekday": preset.game_day_weekday,
        "organizer_name": preset.organizer_name or "",
        "payment_details": preset.payment_details or "",
        "use_scoreboard": use_scoreboard,
        "settings": settings_data,
        "is_default": bool(preset.is_default),
    }


async def _find_default_preset(
    session: AsyncSession,
    community_id: UUID,
) -> CommunityGamePreset | None:
    stmt = (
        select(CommunityGamePreset)
        .where(CommunityGamePreset.community_id == community_id)
        .order_by(
            CommunityGamePreset.is_default.desc(),
            CommunityGamePreset.updated_at.desc(),
            CommunityGamePreset.created_at.desc(),
        )
        .limit(1)
    )
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


async def _persist_and_refresh(
    session: AsyncSession,
    instance: CommunityGamePreset,
) -> CommunityGamePreset:
    if session.in_transaction():
        await session.flush()
    else:
        await session.commit()
    await session.refresh(instance)
    return instance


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


@router.get("/{community_id}/presets/default")
async def get_default_community_preset(
    community_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    service = CommunitiesService(session, bot=_get_bot(request))
    await service.ensure_member(community_id, tg_user_id)

    preset = await _find_default_preset(session, community_id)
    if preset is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Default preset not found",
        )

    return _serialize_preset(preset, community_id)


@router.put("/{community_id}/presets/default")
async def upsert_default_community_preset(
    community_id: UUID,
    payload: DefaultPresetUpsertPayload,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, Any]:
    _ = idempotency_key
    service = CommunitiesService(session, bot=_get_bot(request))
    await service.ensure_manager(community_id, tg_user_id)

    start_time_obj = _parse_time_value(payload.default_start_time, time(19, 0))
    end_time_obj = _parse_time_value(payload.default_end_time, time(22, 0))
    entry_fee_decimal = Decimal(str(payload.default_entry_fee)).quantize(Decimal("0.01"))
    settings_data = dict(payload.settings or {})
    settings_data["use_scoreboard"] = bool(payload.use_scoreboard)

    preset = await _find_default_preset(session, community_id)
    if preset is None:
        preset = CommunityGamePreset(
            community_id=community_id,
            name=payload.name.strip() or "Основной пресет",
            default_player_limit=payload.default_player_limit,
            default_entry_fee=entry_fee_decimal,
            default_start_time=start_time_obj,
            default_end_time=end_time_obj,
            game_day_weekday=payload.game_day_weekday,
            organizer_name=payload.organizer_name.strip(),
            payment_details=payload.payment_details.strip(),
            use_scoreboard=bool(payload.use_scoreboard),
            settings=settings_data,
            is_default=True,
        )
        session.add(preset)
    else:
        preset.name = payload.name.strip() or "Основной пресет"
        preset.default_player_limit = payload.default_player_limit
        preset.default_entry_fee = entry_fee_decimal
        preset.default_start_time = start_time_obj
        preset.default_end_time = end_time_obj
        preset.game_day_weekday = payload.game_day_weekday
        preset.organizer_name = payload.organizer_name.strip()
        preset.payment_details = payload.payment_details.strip()
        preset.use_scoreboard = bool(payload.use_scoreboard)
        preset.settings = settings_data
        preset.is_default = True

    persisted = await _persist_and_refresh(session, preset)
    return _serialize_preset(persisted, community_id)
