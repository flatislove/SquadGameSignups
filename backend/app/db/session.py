from __future__ import annotations

import importlib
from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from backend.app.core.config import settings


class Base(DeclarativeBase):
    pass


_DOMAIN_MODEL_MODULES: tuple[str, ...] = (
    "backend.app.domains.announcements.models",
    "backend.app.domains.communities.models",
    "backend.app.domains.games.models",
    "backend.app.domains.notifications.models",
    "backend.app.domains.players.models",
    "backend.app.domains.venues.models",
)


def register_models() -> None:
    """Import existing domain model modules so Base.metadata has all mapped tables."""
    for module_path in _DOMAIN_MODEL_MODULES:
        try:
            importlib.import_module(module_path)
        except ModuleNotFoundError as exc:
            if exc.name == module_path:
                continue
            raise


def create_db_engine(database_url: str | None = None) -> AsyncEngine:
    url = database_url or settings.database_url
    return create_async_engine(
        url,
        pool_pre_ping=True,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_timeout=settings.db_pool_timeout,
        pool_recycle=settings.db_pool_recycle,
        connect_args={
            "statement_cache_size": 0,
        },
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
        except Exception:
            await session.rollback()
            raise


async def dispose_db_engine() -> None:
    await engine.dispose()