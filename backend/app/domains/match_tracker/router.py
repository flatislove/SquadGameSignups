from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.match_tracker.schemas import (
    ActionLogItem,
    CreateSubstitutionRequest,
    GameMatchItem,
    GameSummaryItem,
    GameTeamItem,
    MatchWorkspaceResponse,
    RecordActionRequest,
    SubstitutionItem,
    UpdateRostersRequest,
    UpsertMatchResultRequest,
)
from backend.app.domains.match_tracker.service import MatchTrackerService

router = APIRouter(tags=["match-tracker"])


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


@router.get(
    "/communities/{community_id}/games",
    response_model=list[GameSummaryItem],
)
async def list_games_for_community(
    community_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[GameSummaryItem]:
    service = MatchTrackerService(session, bot=_get_bot(request))
    return await service.list_community_games(tg_user_id, community_id)


@router.get(
    "/games/{game_id}/match-workspace",
    response_model=MatchWorkspaceResponse,
)
async def get_match_workspace(
    game_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> MatchWorkspaceResponse:
    service = MatchTrackerService(session, bot=_get_bot(request))
    return await service.get_workspace(tg_user_id, game_id)


@router.put(
    "/games/{game_id}/rosters",
    response_model=list[GameTeamItem],
)
async def update_game_rosters(
    game_id: UUID,
    payload: UpdateRostersRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[GameTeamItem]:
    service = MatchTrackerService(session, bot=_get_bot(request))
    return await service.update_rosters(tg_user_id, game_id, payload)


@router.post(
    "/games/{game_id}/matches",
    response_model=GameMatchItem,
    status_code=status.HTTP_201_CREATED,
)
async def upsert_match_result(
    game_id: UUID,
    payload: UpsertMatchResultRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameMatchItem:
    service = MatchTrackerService(session, bot=_get_bot(request))
    return await service.upsert_match_result(tg_user_id, game_id, payload)


@router.post(
    "/games/{game_id}/substitutions",
    response_model=SubstitutionItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_match_substitution(
    game_id: UUID,
    payload: CreateSubstitutionRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> SubstitutionItem:
    service = MatchTrackerService(session, bot=_get_bot(request))
    return await service.create_substitution(tg_user_id, game_id, payload)


@router.post(
    "/games/{game_id}/actions",
    response_model=ActionLogItem,
    status_code=status.HTTP_201_CREATED,
)
async def record_game_action(
    game_id: UUID,
    payload: RecordActionRequest,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> ActionLogItem:
    service = MatchTrackerService(session, bot=_get_bot(request))
    return await service.record_action(tg_user_id, game_id, payload)


@router.delete(
    "/games/{game_id}/actions/{action_log_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def undo_game_action(
    game_id: UUID,
    action_log_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = MatchTrackerService(session, bot=_get_bot(request))
    await service.undo_action(tg_user_id, game_id, action_log_id)


@router.post(
    "/games/{game_id}/lineups/balance",
    response_model=dict[str, Any],
)
async def balance_game_lineups(
    game_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    """Generate up to 5 balanced lineups using TrueSkill algorithm.

    Returns dict with variants list, each variant having teams with player assignments.
    """
    service = MatchTrackerService(session, bot=_get_bot(request))
    return await service.balance_lineups(game_id=game_id, tg_user_id=tg_user_id)


@router.post(
    "/games/{game_id}/match-tracker/live-table",
    response_model=dict[str, Any],
)
async def publish_or_update_live_table(
    game_id: UUID,
    request: Request,
    payload: dict[str, Any] | None = Body(default=None),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    """Publish or update the live match table message for a game."""
    service = MatchTrackerService(session, bot=_get_bot(request))
    explicit_chat_id = (
        payload.get("chat_id")
        if isinstance(payload, dict) and payload.get("chat_id") is not None
        else None
    )
    if explicit_chat_id is not None:
        return await service.publish_or_update_live_table(
            game_id=game_id,
            tg_user_id=tg_user_id,
            chat_id=explicit_chat_id,
        )
    return await service.publish_or_update_live_table(
        game_id=game_id,
        tg_user_id=tg_user_id,
    )
