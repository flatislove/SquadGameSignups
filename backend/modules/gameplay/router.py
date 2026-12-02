from fastapi import APIRouter

from .live import router as live_router
from .scoreboard import router as scoreboard_router

router = APIRouter(prefix="/gameplay", tags=["gameplay"])
router.include_router(live_router)

api_scoreboard_router = APIRouter(prefix="/api/scoreboard", tags=["scoreboard"])
api_scoreboard_router.include_router(scoreboard_router)