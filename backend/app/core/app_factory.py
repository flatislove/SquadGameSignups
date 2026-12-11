from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.app.api.routes import router as system_router
from backend.app.core.config import settings
from backend.app.core.errors import register_exception_handlers
from backend.app.core.lifespan import lifespan
from backend.app.db.session import register_models
from backend.app.domains.announcements.router import router as announcements_router
from backend.app.domains.auth.router import router as auth_router
from backend.app.domains.communities.router import router as communities_router
from backend.app.domains.community_actions.router import router as community_actions_router
from backend.app.domains.finance.router import router as finance_router
from backend.app.domains.games.router import router as games_router
from backend.app.domains.match_tracker.router import router as match_tracker_router
from backend.app.domains.participants.router import router as participants_router
from backend.app.domains.players.router import router as players_router
from backend.app.domains.reports.router import router as reports_router
from backend.app.domains.signups.router import router as signups_router
from backend.app.domains.venues.router import router as venues_router

logger = logging.getLogger(__name__)

_ROUTERS: tuple[Any, ...] = (
    system_router,
    auth_router,
    communities_router,
    community_actions_router,
    games_router,
    match_tracker_router,
    finance_router,
    announcements_router,
    venues_router,
    participants_router,
    players_router,
    reports_router,
    signups_router,
)


def _normalize_cors_origins(origins: Any) -> list[str]:
    if not origins:
        return []
    if isinstance(origins, str):
        return [item.strip() for item in origins.split(",") if item.strip()]
    normalized: list[str] = []
    for item in origins:
        cleaned = str(item).strip()
        if cleaned and cleaned not in normalized:
            normalized.append(cleaned)
    return normalized


def build_app() -> FastAPI:
    register_models()
    app = FastAPI(title="SquadGameSignups API", version="0.1.0", lifespan=lifespan)

    origins = _normalize_cors_origins(getattr(settings, "cors_origins", None))
    allow_credentials = "*" not in origins
    if not allow_credentials:
        logger.warning("CORS allow_origins contains '*'; disabling allow_credentials for security")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=allow_credentials,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)
    for router_item in _ROUTERS:
        if router_item is system_router:
            app.include_router(router_item)
        else:
            app.include_router(router_item, prefix="/api")
    return app
