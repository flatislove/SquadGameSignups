from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.session import get_db_session
from backend.app.domains.auth.router import get_current_tg_user_id
from backend.app.domains.players.schemas import PlayerCreate, PlayerResponse
from backend.app.domains.players.service import PlayersService

router = APIRouter(
    prefix="/communities/{community_id}/players",
    tags=["players"],
)


@router.get("", response_model=list[PlayerResponse])
async def list_community_players(
    community_id: UUID,
    include_inactive: bool = Query(default=False),
    _tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[PlayerResponse]:
    return await PlayersService(session).list_players(
        community_id,
        include_inactive=include_inactive,
    )


@router.post("", response_model=PlayerResponse, status_code=status.HTTP_201_CREATED)
async def create_community_player(
    community_id: UUID,
    payload: PlayerCreate,
    _authorization: str | None = Header(default=None),
    _tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> PlayerResponse:
    return await PlayersService(session).create_player(community_id, payload)