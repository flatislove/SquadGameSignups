from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI
from sqlalchemy.exc import SQLAlchemyError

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
from backend.app.domains.scoreboard import close_client
from backend.app.domains.scoreboard import models as scoreboard_models  # noqa: F401
from backend.app.domains.signups import models as signups_models  # noqa: F401
from backend.app.domains.venues import models as venues_models  # noqa: F401

logger = logging.getLogger(__name__)


async def _init_database_schema() -> None:
    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    except SQLAlchemyError as exc:
        logger.error("Failed to initialize database schema during lifespan startup: %s", exc, exc_info=True)
        raise


async def _shutdown_resources(app: FastAPI) -> None:
    try:
        await close_client()
    except Exception as exc:
        logger.warning("Failed to close scoreboard API client cleanly: %s", exc)

    bot: Any = getattr(app.state, "bot", None)
    if bot is not None and getattr(bot, "session", None) is not None:
        try:
            await bot.session.close()
        except Exception as exc:
            logger.warning("Failed to close Telegram bot session cleanly: %s", exc)

    try:
        await dispose_db_engine()
    except Exception as exc:
        logger.warning("Failed to dispose database engine cleanly: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_bot_logging()
    bot, dp = create_bot_and_dispatcher()
    app.state.bot = bot
    app.state.dp = dp

    await _init_database_schema()

    try:
        yield
    finally:
        await _shutdown_resources(app)
