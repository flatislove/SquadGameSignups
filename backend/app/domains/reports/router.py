from __future__ import annotations

from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException

from .schemas import GameReportDetailsOut, ReportsOverviewOut
from .service import ReportsService

router = APIRouter(
    prefix="/communities/{community_id}/reports",
    tags=["reports"],
)


def _parse_uuid(value: str, field_name: str) -> str:
    try:
        return str(UUID(value))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"Некорректный {field_name}") from exc


def get_reports_service() -> ReportsService:
    raise NotImplementedError("Подключите провайдер ReportsService в зависимостях приложения")


async def get_current_community_player_id(
    community_id: str,
) -> str:
    _parse_uuid(community_id, "community_id")
    raise NotImplementedError("Подключите резолвер player_id для сообщества")


@router.get("", response_model=ReportsOverviewOut)
async def get_community_reports(
    community_id: str,
    user_player_id: str = Depends(get_current_community_player_id),
    service: ReportsService = Depends(get_reports_service),
) -> ReportsOverviewOut:
    valid_community_id = _parse_uuid(community_id, "community_id")
    return await service.build_overview(
        community_id=valid_community_id,
        user_player_id=user_player_id,
    )


@router.get("/games/{game_id}", response_model=GameReportDetailsOut)
async def get_game_report_details(
    community_id: str,
    game_id: str,
    service: ReportsService = Depends(get_reports_service),
) -> GameReportDetailsOut:
    valid_community_id = _parse_uuid(community_id, "community_id")
    valid_game_id = _parse_uuid(game_id, "game_id")
    game = await service.get_game(
        community_id=valid_community_id,
        game_id=valid_game_id,
    )
    if not game:
        raise HTTPException(status_code=404, detail="Игра не найдена")
    return await service.build_game_details(
        community_id=valid_community_id,
        game_id=valid_game_id,
        game=game,
    )