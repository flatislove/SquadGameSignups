from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.session import get_db_session
from backend.app.domains.auth.router import get_current_tg_user_id
from backend.app.domains.games.schemas import (
    GameCreateRequest,
    GameResponse,
    GameSignupResponse,
    GameUpdateRequest,
    SetResultRequest,
)
from backend.app.domains.games.service import GamesService
from backend.app.domains.trueskill.schemas import TeamBalanceResult

router = APIRouter(prefix="/games", tags=["games"])


@router.post("", response_model=GameResponse, status_code=status.HTTP_201_CREATED)
async def create_game(
    payload: GameCreateRequest,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameResponse:
    service = GamesService(session)
    return await service.create_game(tg_user_id, payload)


@router.get("/community/{community_id}", response_model=list[GameResponse])
async def list_community_games(
    community_id: uuid.UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[GameResponse]:
    service = GamesService(session)
    return await service.list_community_games(community_id, tg_user_id)


@router.get("/{game_id}", response_model=GameResponse)
async def get_game(
    game_id: uuid.UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameResponse:
    service = GamesService(session)
    game = await service.get_game_or_404(game_id)
    await service.communities_service.ensure_member(game.community_id, tg_user_id)
    return await service.to_game_response(game)


@router.get("/{game_id}/signups", response_model=list[GameSignupResponse])
async def list_game_signups(
    game_id: uuid.UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[GameSignupResponse]:
    service = GamesService(session)
    game = await service.get_game_or_404(game_id)
    await service.communities_service.ensure_member(game.community_id, tg_user_id)
    signups = await service.repo.list_signups(game.id)
    return [GameSignupResponse.model_validate(item) for item in signups]


@router.patch("/{game_id}", response_model=GameResponse)
async def update_game(
    game_id: uuid.UUID,
    payload: GameUpdateRequest,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameResponse:
    service = GamesService(session)
    return await service.update_game(game_id, tg_user_id, payload)


@router.post("/{game_id}/signup", response_model=GameSignupResponse, status_code=status.HTTP_201_CREATED)
async def signup_for_game(
    game_id: uuid.UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameSignupResponse:
    service = GamesService(session)
    signup = await service.signup(game_id, tg_user_id)
    return GameSignupResponse.model_validate(signup)


@router.delete("/{game_id}/signup", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_game_signup(
    game_id: uuid.UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = GamesService(session)
    await service.cancel_signup(game_id, tg_user_id)


@router.post("/{game_id}/balance", response_model=TeamBalanceResult)
async def balance_game_teams(
    game_id: uuid.UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> TeamBalanceResult:
    service = GamesService(session)
    return await service.balance_teams(game_id, tg_user_id)


@router.post("/{game_id}/set-result", response_model=GameResponse)
async def record_game_set_result(
    game_id: uuid.UUID,
    payload: SetResultRequest,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameResponse:
    service = GamesService(session)
    return await service.record_set_result(game_id, tg_user_id, payload)