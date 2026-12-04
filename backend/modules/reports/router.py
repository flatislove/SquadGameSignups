from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.core.auth import CurrentUser, get_current_user
from backend.modules.reports.schemas import GameReportResponse, PersonalReportResponse
from backend.modules.reports.service import ReportsService

router = APIRouter(prefix="/api/reports", tags=["reports"])
service = ReportsService()


@router.get("/me", response_model=PersonalReportResponse)
async def get_my_report(
    chat_id: int | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> PersonalReportResponse:
    return await service.get_personal_report(user=user, chat_id=chat_id)


@router.get("/game/{game_id}", response_model=GameReportResponse)
async def get_game_report(
    game_id: str,
    chat_id: int | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> GameReportResponse:
    return await service.get_game_report(game_id=game_id, user=user, chat_id=chat_id)