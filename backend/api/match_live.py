from __future__ import annotations

from fastapi import APIRouter, Depends

from backend.api.match_logs import router as logs_router
from backend.api.match_matches import router as matches_router
from backend.api.match_rating import router as rating_router
from backend.api.match_teams import router as teams_router
from backend.core.auth import get_current_user

router = APIRouter(
    prefix="/api/match",
    tags=["match"],
    dependencies=[Depends(get_current_user)],
    responses={
        403: {"description": "Недостаточно прав для ведения матча или статистики"},
        404: {"description": "Игра или матч не найдены"},
        409: {"description": "Конфликт состояния игры или матча"},
    },
)

router.include_router(teams_router)
router.include_router(matches_router)
router.include_router(logs_router)
router.include_router(rating_router)