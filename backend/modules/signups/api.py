from __future__ import annotations

from fastapi import APIRouter

from backend.modules.signups.players_routes import router as players_router
from backend.modules.signups.routes import router as signups_router

router = APIRouter(prefix="/api/signups", tags=["signups"])
router.include_router(players_router)
router.include_router(signups_router)

__all__ = ["router"]