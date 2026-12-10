from __future__ import annotations

from typing import Any
import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.core.errors import AppError, NotFoundError
from backend.app.db.session import get_db_session
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.reports.repository import ReportsRepository
from backend.app.domains.reports.schemas import GameReportDetailsOut, ReportsOverviewOut
from backend.app.domains.reports.service import ReportsService

router = APIRouter(
    prefix="/communities/{community_id}/reports",
    tags=["reports"],
)


def _parse_uuid(value: str, field_name: str) -> uuid.UUID:
    try:
        return uuid.UUID(value.strip())
    except (ValueError, AttributeError) as exc:
        raise AppError(
            "INVALID_UUID",
            f"Некорректный {field_name}",
            status_code=422,
        ) from exc


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


def _build_reports_service(session: AsyncSession, bot: Any | None = None) -> ReportsService:
    return ReportsService(ReportsRepository(session), bot=bot)


@router.get("", response_model=ReportsOverviewOut)
async def get_community_reports(
    community_id: str,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> ReportsOverviewOut:
    valid_community_id = _parse_uuid(community_id, "community_id")
    bot = _get_bot(request)
    await CommunitiesService(session, bot=bot).ensure_member(valid_community_id, tg_user_id)

    service = _build_reports_service(session, bot=bot)
    user_player_id = await service.resolve_community_player_id(
        community_id=str(valid_community_id),
        tg_user_id=tg_user_id,
    )
    return await service.build_overview(
        community_id=str(valid_community_id),
        user_player_id=user_player_id,
    )


@router.get("/games/{game_id}", response_model=GameReportDetailsOut)
async def get_game_report_details(
    community_id: str,
    game_id: str,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameReportDetailsOut:
    valid_community_id = _parse_uuid(community_id, "community_id")
    valid_game_id = _parse_uuid(game_id, "game_id")
    bot = _get_bot(request)
    await CommunitiesService(session, bot=bot).ensure_member(valid_community_id, tg_user_id)

    service = _build_reports_service(session, bot=bot)
    game = await service.get_game(
        community_id=str(valid_community_id),
        game_id=str(valid_game_id),
    )
    if not game:
        raise NotFoundError("Игра не найдена")

    return await service.build_game_details(
        community_id=str(valid_community_id),
        game_id=str(valid_game_id),
        game=game,
    )
