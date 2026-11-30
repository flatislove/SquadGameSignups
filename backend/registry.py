from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, FastAPI

from backend.api.day_lifecycle import router as day_lifecycle_router
from backend.api.day_report import router as day_report_router
from backend.api.match_live import router as match_live_router
from backend.api.reports import router as reports_router
from backend.core.auth import get_current_user
from backend.modules.announcements.api import router as announcements_router
from backend.modules.gameplay.api import router as gameplay_router
from backend.modules.groups.api import router as groups_router
from backend.modules.lineup_balance.router import router as lineup_balance_router
from backend.modules.payments.api import router as payments_router
from backend.modules.signups.api import router as signups_router
from backend.modules.venues.api import router as venues_router

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/me", tags=["me"])


@router.get("/context")
async def get_my_context(user: dict = Depends(get_current_user)):
    """Returns user info and context for Two-Entry Web App."""
    return {
        "id": user.get("id"),
        "first_name": user.get("first_name"),
        "last_name": user.get("last_name"),
        "username": user.get("username"),
    }


def register_all_routers(app: FastAPI) -> None:
    if getattr(app.state, "_routers_registered", False):
        return

    app.include_router(router)
    app.include_router(groups_router)
    app.include_router(announcements_router)
    app.include_router(day_lifecycle_router)
    app.include_router(day_report_router)
    app.include_router(signups_router)
    app.include_router(payments_router)
    app.include_router(venues_router)
    app.include_router(gameplay_router)
    app.include_router(lineup_balance_router)
    app.include_router(match_live_router)
    app.include_router(reports_router)

    app.state._routers_registered = True
    logger.info("Registered all API routers")