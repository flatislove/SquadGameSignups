from __future__ import annotations

import logging
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.match_tracker.repo import (
    GamesWorkspaceRepoMixin,
    MatchesRepoMixin,
    RostersRepoMixin,
    SubstitutionsLogsRepoMixin,
)

logger = logging.getLogger(__name__)


class MatchTrackerRepository(
    GamesWorkspaceRepoMixin,
    RostersRepoMixin,
    MatchesRepoMixin,
    SubstitutionsLogsRepoMixin,
):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def flush(self) -> None:
        await self._session.flush()

    async def commit(self) -> None:
        await self._session.commit()

    async def rollback(self) -> None:
        await self._session.rollback()
