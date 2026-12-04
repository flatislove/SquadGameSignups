from __future__ import annotations

import logging

from fastapi import FastAPI

from backend.modules.games.router import router as games_router
from backend.modules.groups.router import router as groups_router
from backend.modules.matches.router import router as matches_router
from backend.modules.payments.router import router as payments_router
from backend.modules.players.router import router as players_router
from backend.modules.reports.router import router as reports_router
from backend.modules.scoreboard.router import router as scoreboard_router
from backend.modules.signups.router import router as signups_router

logger = logging.getLogger(__name__)


def register_all_routers(app: FastAPI) -> None:
    if getattr(app.state, "_routers_registered", False):
        return

    app.include_router(groups_router)
    app.include_router(players_router)
    app.include_router(games_router)
    app.include_router(signups_router)
    app.include_router(matches_router)
    app.include_router(scoreboard_router)
    app.include_router(payments_router)
    app.include_router(reports_router)

    app.state._routers_registered = True
    logger.info("Registered all modular routers")