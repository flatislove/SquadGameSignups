from __future__ import annotations

from fastapi import APIRouter

from backend.api.match_logs import router as logs_router
from backend.api.match_matches import router as matches_router
from backend.api.match_rating import router as rating_router
from backend.api.match_teams import router as teams_router

router = APIRouter(prefix="/api/match", tags=["match"])

router.include_router(teams_router)
router.include_router(matches_router)
router.include_router(logs_router)
router.include_router(rating_router)