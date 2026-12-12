from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.games.schemas import (
    GameCreateRequest,
    GameResponse,
    GameUpdateRequest,
    SetResultRequest,
)
from backend.app.domains.games.service import GamesService
from backend.app.domains.signups.schemas import SignupParticipant
from backend.app.domains.trueskill.schemas import (
    GameRatingRecalculateRequest,
    TeamBalanceResult,
)

router = APIRouter(prefix="/games", tags=["games"])


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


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


@router.post("/{game_id}/recalculate-ratings", response_model=GameResponse)
async def recalculate_game_ratings(
    game_id: uuid.UUID,
    request: Request,
    payload: GameRatingRecalculateRequest | None = Body(default=None),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameResponse:
    service = GamesService(session, bot=_get_bot(request))
    return await service.recalculate_game_ratings(game_id, tg_user_id, payload)
