from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI

from backend.app.bot import configure_bot_logging, create_bot_and_dispatcher
from backend.app.db.session import Base, dispose_db_engine, engine
from backend.app.domains.announcements import models as announcements_models
from backend.app.domains.auth import models as auth_models
from backend.app.domains.communities import models as communities_models
from backend.app.domains.community_actions import models as community_actions_models
from backend.app.domains.finance import models as finance_models
from backend.app.domains.games import models as games_models
from backend.app.domains.match_tracker import models as match_tracker_models
from backend.app.domains.notifications import models as notifications_models
from backend.app.domains.participants import models as participants_models
from backend.app.domains.players import models as players_models
from backend.app.domains.venues import models as venues_models

_MODELS = (
    announcements_models,
    auth_models,
    communities_models,
    community_actions_models,
    finance_models,
    games_models,
    match_tracker_models,
    notifications_models,
    participants_models,
    players_models,
    venues_models,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_bot_logging()
    bot, dp = create_bot_and_dispatcher()
    app.state.bot = bot
    app.state.dp = dp

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    try:
        yield
    finally:
        await bot.session.close()
        await dispose_db_engine()