from __future__ import annotations

import importlib
import logging
from collections.abc import AsyncGenerator
from typing import Any

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from backend.app.core.config import settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    pass


_DOMAIN_MODEL_MODULES: tuple[str, ...] = (
    "backend.app.domains.announcements.models",
    "backend.app.domains.auth.models",
    "backend.app.domains.communities.models",
    "backend.app.domains.community_actions.models",
    "backend.app.domains.finance.models",
    "backend.app.domains.games.models",
    "backend.app.domains.match_tracker.models",
    "backend.app.domains.notifications.models",
    "backend.app.domains.participants.models",
    "backend.app.domains.players.models",
    "backend.app.domains.reports.models",
    "backend.app.domains.signups.models",
    "backend.app.domains.venues.models",
)


def _normalize_database_url(database_url: str | None) -> str:
    raw = (database_url or settings.database_url or "").strip()
    if not raw:
        raise ValueError("Database URL must not be empty")
    return raw


def register_models() -> list[str]:
    """Import domain model modules so Base.metadata has all mapped tables."""
    loaded: list[str] = []
    for module_path in _DOMAIN_MODEL_MODULES:
        try:
            importlib.import_module(module_path)
            loaded.append(module_path)
        except ModuleNotFoundError as exc:
            if exc.name == module_path or module_path.startswith(f"{exc.name}."):
                logger.debug("Optional or unrefactored model module skipped: %s", module_path)
                continue
            raise
    return loaded


def create_db_engine(database_url: str | None = None) -> AsyncEngine:
    url = _normalize_database_url(database_url)
    connect_args: dict[str, Any] = {
        "statement_cache_size": 0,
    }
    return create_async_engine(
        url,
        pool_pre_ping=True,
        pool_size=int(settings.db_pool_size),
        max_overflow=int(settings.db_max_overflow),
        pool_timeout=float(settings.db_pool_timeout),
        pool_recycle=int(settings.db_pool_recycle),
        connect_args=connect_args,
    )


engine: AsyncEngine = create_db_engine()

AsyncSessionLocal: async_sessionmaker[AsyncSession] = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db_session() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        try:
            yield session
            if session.in_transaction():
                await session.commit()
        except Exception:
            if session.in_transaction():
                await session.rollback()
            raise


async def dispose_db_engine() -> None:
    await engine.dispose()
