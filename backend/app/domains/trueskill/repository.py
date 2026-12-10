from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.trueskill.models import PlayerRating
from backend.app.domains.trueskill.schemas import UpdatedRating
from backend.app.domains.trueskill.service import DEFAULT_MU, DEFAULT_SIGMA


class TrueSkillRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_community_and_players(
        self,
        community_id: uuid.UUID,
        player_ids: list[uuid.UUID],
        *,
        for_update: bool = False,
    ) -> dict[uuid.UUID, PlayerRating]:
        if not player_ids:
            return {}
        unique_ids = list(dict.fromkeys(player_ids))
        stmt = select(PlayerRating).where(
            PlayerRating.community_id == community_id,
            PlayerRating.player_id.in_(unique_ids),
        )
        if for_update:
            stmt = stmt.with_for_update()
        result = await self.session.execute(stmt)
        return {row.player_id: row for row in result.scalars().all()}

    async def upsert_ratings(
        self,
        community_id: uuid.UUID,
        updates_by_player_id: dict[uuid.UUID, UpdatedRating],
        *,
        matched_at: datetime | None = None,
    ) -> dict[uuid.UUID, PlayerRating]:
        if not updates_by_player_id:
            return {}

        existing = await self.get_by_community_and_players(
            community_id,
            list(updates_by_player_id.keys()),
            for_update=True,
        )
        now_ts = matched_at or utc_now()
        saved: dict[uuid.UUID, PlayerRating] = {}

        for player_id, upd in updates_by_player_id.items():
            row = existing.get(player_id)
            if row is None:
                row = PlayerRating(
                    community_id=community_id,
                    player_id=player_id,
                    mu=upd.mu,
                    sigma=upd.sigma,
                    games_played=1,
                    last_match_at=now_ts,
                )
                self.session.add(row)
            else:
                row.mu = upd.mu
                row.sigma = upd.sigma
                row.games_played = int(row.games_played or 0) + 1
                row.last_match_at = now_ts
                row.updated_at = utc_now()
            saved[player_id] = row

        await self.session.flush()
        return saved

    async def ensure_defaults(
        self,
        community_id: uuid.UUID,
        player_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, tuple[float, float]]:
        existing = await self.get_by_community_and_players(community_id, player_ids)
        result: dict[uuid.UUID, tuple[float, float]] = {}
        for pid in dict.fromkeys(player_ids):
            row = existing.get(pid)
            if row is not None:
                result[pid] = (float(row.mu), float(row.sigma))
            else:
                result[pid] = (DEFAULT_MU, DEFAULT_SIGMA)
        return result
