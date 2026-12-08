from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.session import get_db_session
from backend.app.domains.auth.router import get_current_tg_user_id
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


@router.get(
    "/communities/{community_id}/games",
    response_model=list[GameSummaryItem],
)
async def list_games_for_community(
    community_id: UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[GameSummaryItem]:
    return await MatchTrackerService(session).list_community_games(tg_user_id, community_id)


@router.get(
    "/games/{game_id}/match-workspace",
    response_model=MatchWorkspaceResponse,
)
async def get_match_workspace(
    game_id: UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> MatchWorkspaceResponse:
    return await MatchTrackerService(session).get_workspace(tg_user_id, game_id)


@router.put(
    "/games/{game_id}/rosters",
    response_model=list[GameTeamItem],
)
async def update_game_rosters(
    game_id: UUID,
    payload: UpdateRostersRequest,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[GameTeamItem]:
    return await MatchTrackerService(session).update_rosters(tg_user_id, game_id, payload)


@router.post(
    "/games/{game_id}/matches",
    response_model=GameMatchItem,
    status_code=status.HTTP_201_CREATED,
)
async def upsert_match_result(
    game_id: UUID,
    payload: UpsertMatchResultRequest,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameMatchItem:
    return await MatchTrackerService(session).upsert_match_result(tg_user_id, game_id, payload)


@router.post(
    "/games/{game_id}/substitutions",
    response_model=SubstitutionItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_match_substitution(
    game_id: UUID,
    payload: CreateSubstitutionRequest,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> SubstitutionItem:
    return await MatchTrackerService(session).create_substitution(tg_user_id, game_id, payload)


@router.post(
    "/games/{game_id}/actions",
    response_model=ActionLogItem,
    status_code=status.HTTP_201_CREATED,
)
async def record_game_action(
    game_id: UUID,
    payload: RecordActionRequest,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> ActionLogItem:
    return await MatchTrackerService(session).record_action(tg_user_id, game_id, payload)


@router.delete(
    "/games/{game_id}/matches/{match_id}/actions/last",
    response_model=ActionLogItem,
)
async def undo_last_match_action(
    game_id: UUID,
    match_id: UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> ActionLogItem:
    return await MatchTrackerService(session).undo_last_match_action(
        tg_user_id,
        game_id,
        match_id,
    )


@router.delete(
    "/games/{game_id}/actions/{action_log_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def undo_game_action(
    game_id: UUID,
    action_log_id: UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    await MatchTrackerService(session).undo_action(tg_user_id, game_id, action_log_id)