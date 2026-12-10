from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.core.errors import NotFoundError
from backend.app.db.session import get_db_session
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.presets import (
    _PRESET_COLUMNS,
    _normalize_preset_row,
    resolve_community_preset,
)
from backend.app.domains.games.schemas import (
    GameCreateRequest,
    GameResponse,
    GameUpdateRequest,
    SetResultRequest,
)
from backend.app.domains.games.service import GamesService
from backend.app.domains.signups.schemas import SignupParticipant
from backend.app.domains.trueskill.schemas import TeamBalanceResult

router = APIRouter(prefix="/games", tags=["games"])


class PresetUpsertRequest(BaseModel):
    name: str = Field(default="Основной пресет", min_length=1, max_length=120)
    default_player_limit: int = Field(default=18, ge=1, le=100)
    default_entry_fee: Decimal = Field(default=Decimal("0.00"), ge=0)
    default_start_time: str = Field(default="19:00", min_length=4, max_length=8)
    default_end_time: str = Field(default="22:00", min_length=4, max_length=8)
    default_venue_id: uuid.UUID | None = None
    game_day_weekday: int | None = Field(default=None, ge=0, le=6)
    organizer_name: str = Field(default="", max_length=120)
    payment_details: str = Field(default="", max_length=256)
    use_scoreboard: bool = False
    settings: dict[str, Any] = Field(default_factory=dict)
    is_default: bool = True


class PresetResponse(BaseModel):
    id: uuid.UUID
    community_id: uuid.UUID
    name: str
    default_player_limit: int
    default_entry_fee: Decimal
    default_start_time: str
    default_end_time: str
    default_venue_id: uuid.UUID | None = None
    game_day_weekday: int | None = None
    organizer_name: str = ""
    payment_details: str = ""
    use_scoreboard: bool = False
    settings: dict[str, Any] = Field(default_factory=dict)
    is_default: bool = False


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


def _format_time_str(val: Any, fallback: str) -> str:
    if val is None:
        return fallback
    s = str(val)
    return s[:5] if len(s) >= 5 else s


def _to_preset_response(raw: dict[str, Any]) -> PresetResponse:
    norm = _normalize_preset_row(raw)
    settings = dict(norm.get("settings") or {})
    use_scoreboard = bool(norm.get("use_scoreboard", settings.get("use_scoreboard", False)))
    settings["use_scoreboard"] = use_scoreboard
    return PresetResponse(
        id=norm["id"],
        community_id=norm["community_id"],
        name=str(norm.get("name") or "Основной пресет"),
        default_player_limit=int(norm.get("default_player_limit") or 18),
        default_entry_fee=Decimal(str(norm.get("default_entry_fee") or "0.00")),
        default_start_time=_format_time_str(norm.get("default_start_time"), "19:00"),
        default_end_time=_format_time_str(norm.get("default_end_time"), "22:00"),
        default_venue_id=norm.get("default_venue_id"),
        game_day_weekday=norm.get("game_day_weekday"),
        organizer_name=str(norm.get("organizer_name") or ""),
        payment_details=str(norm.get("payment_details") or ""),
        use_scoreboard=use_scoreboard,
        settings=settings,
        is_default=bool(norm.get("is_default", False)),
    )


@router.get("/communities/{community_id}/presets/default", response_model=PresetResponse)
async def get_default_community_preset(
    community_id: uuid.UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> PresetResponse:
    communities_service = CommunitiesService(session, bot=_get_bot(request))
    await communities_service.ensure_member(community_id, tg_user_id)
    preset = await resolve_community_preset(session, community_id, None, raise_if_missing=False)
    if preset is None:
        raise NotFoundError("Default preset not found")
    return _to_preset_response(preset)


@router.put("/communities/{community_id}/presets/default", response_model=PresetResponse)
async def upsert_default_community_preset(
    community_id: uuid.UUID,
    payload: PresetUpsertRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> PresetResponse:
    communities_service = CommunitiesService(session, bot=_get_bot(request))
    await communities_service.get_community_or_404(community_id)
    await communities_service.ensure_manager(community_id, tg_user_id)

    merged_settings = dict(payload.settings or {})
    merged_settings["use_scoreboard"] = bool(payload.use_scoreboard)

    existing = await resolve_community_preset(session, community_id, None, raise_if_missing=False)
    if existing is not None:
        preset_id = existing["id"]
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
                {
                    "preset_id": preset_id,
                    "community_id": community_id,
                    "name": payload.name.strip(),
                    "default_player_limit": payload.default_player_limit,
                    "default_entry_fee": payload.default_entry_fee,
                    "default_start_time": payload.default_start_time,
                    "default_end_time": payload.default_end_time,
                    "default_venue_id": payload.default_venue_id,
                    "game_day_weekday": payload.game_day_weekday,
                    "organizer_name": payload.organizer_name.strip(),
                    "payment_details": payload.payment_details.strip(),
                    "settings": __import__("json").dumps(merged_settings),
                    "is_default": bool(payload.is_default),
                },
            )
        ).mappings().first()
    else:
        import json as _json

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
                {
                    "community_id": community_id,
                    "name": payload.name.strip(),
                    "default_player_limit": payload.default_player_limit,
                    "default_entry_fee": payload.default_entry_fee,
                    "default_start_time": payload.default_start_time,
                    "default_end_time": payload.default_end_time,
                    "default_venue_id": payload.default_venue_id,
                    "game_day_weekday": payload.game_day_weekday,
                    "organizer_name": payload.organizer_name.strip(),
                    "payment_details": payload.payment_details.strip(),
                    "settings": _json.dumps(merged_settings),
                    "is_default": bool(payload.is_default),
                },
            )
        ).mappings().first()

    await session.commit()
    return _to_preset_response(dict(row))


@router.post("", response_model=GameResponse, status_code=status.HTTP_201_CREATED)
async def create_game(
    payload: GameCreateRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameResponse:
    service = GamesService(session, bot=_get_bot(request))
    return await service.create_game(tg_user_id, payload)


@router.get("/{game_id}", response_model=GameResponse)
async def get_game(
    game_id: uuid.UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameResponse:
    service = GamesService(session, bot=_get_bot(request))
    return await service.get_game(game_id, tg_user_id)


@router.get("/{game_id}/signups", response_model=list[SignupParticipant])
async def list_game_signups(
    game_id: uuid.UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[SignupParticipant]:
    service = GamesService(session, bot=_get_bot(request))
    return await service.list_game_signups(game_id, tg_user_id)


@router.patch("/{game_id}", response_model=GameResponse)
async def update_game(
    game_id: uuid.UUID,
    payload: GameUpdateRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameResponse:
    service = GamesService(session, bot=_get_bot(request))
    return await service.update_game(game_id, tg_user_id, payload)


@router.post("/{game_id}/balance", response_model=TeamBalanceResult)
async def balance_game_teams(
    game_id: uuid.UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> TeamBalanceResult:
    service = GamesService(session, bot=_get_bot(request))
    return await service.balance_teams(game_id, tg_user_id)


@router.post("/{game_id}/set-result", response_model=GameResponse)
async def record_game_set_result(
    game_id: uuid.UUID,
    payload: SetResultRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameResponse:
    service = GamesService(session, bot=_get_bot(request))
    return await service.record_set_result(game_id, tg_user_id, payload)
