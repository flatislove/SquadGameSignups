from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.players.schemas import PlayerCreate, PlayerResponse
from backend.app.domains.players.service import PlayersService

router = APIRouter(
    prefix="/communities/{community_id}/players",
    tags=["players"],
)


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


@router.get("", response_model=list[PlayerResponse])
async def list_community_players(
    community_id: UUID,
    request: Request,
    include_inactive: bool = Query(default=False),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[PlayerResponse]:
    service = PlayersService(session, bot=_get_bot(request))
    return await service.list_players(
        community_id,
        tg_user_id,
        include_inactive=include_inactive,
    )


@router.post("", response_model=PlayerResponse, status_code=status.HTTP_201_CREATED)
async def create_community_player(
    community_id: UUID,
    payload: PlayerCreate,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> PlayerResponse:
    service = PlayersService(session, bot=_get_bot(request))
    return await service.create_player(
        community_id,
        tg_user_id,
        payload,
    )
