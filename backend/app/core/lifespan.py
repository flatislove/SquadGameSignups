from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI

from backend.app.bot import configure_bot_logging, create_bot_and_dispatcher
from backend.app.db.session import Base, dispose_db_engine, engine
from backend.app.domains.announcements import models as announcements_models  # noqa: F401
from backend.app.domains.auth import models as auth_models  # noqa: F401
from backend.app.domains.communities import models as communities_models  # noqa: F401
from backend.app.domains.community_actions import models as community_actions_models  # noqa: F401
from backend.app.domains.finance import models as finance_models  # noqa: F401
from backend.app.domains.games import models as games_models  # noqa: F401
from backend.app.domains.notifications import models as notifications_models  # noqa: F401
from backend.app.domains.participants import models as participants_models  # noqa: F401
from backend.app.domains.players import models as players_models  # noqa: F401
from backend.app.domains.signups import models as signups_models  # noqa: F401
from backend.app.domains.venues import models as venues_models  # noqa: F401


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