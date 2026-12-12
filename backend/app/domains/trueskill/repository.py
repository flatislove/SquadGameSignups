from __future__ import annotations

from datetime import datetime
import logging
import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.trueskill.models import PlayerRating
from backend.app.domains.trueskill.schemas import UpdatedRating
from backend.app.domains.trueskill.service import DEFAULT_MU, DEFAULT_SIGMA

logger = logging.getLogger(__name__)


def _unique_uuids(player_ids: list[uuid.UUID]) -> list[uuid.UUID]:
    seen: set[uuid.UUID] = set()
    result: list[uuid.UUID] = []
    for pid in player_ids:
        if pid not in seen:
            seen.add(pid)
            result.append(pid)
    return result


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
        unique_ids = _unique_uuids(player_ids)
        stmt = (
            select(PlayerRating)
            .where(
                PlayerRating.community_id == community_id,
                PlayerRating.player_id.in_(unique_ids),
            )
            .order_by(PlayerRating.player_id.asc())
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

        ordered_ids = sorted(updates_by_player_id.keys(), key=str)
        existing = await self.get_by_community_and_players(
            community_id,
            ordered_ids,
            for_update=True,
        )
        now_ts = matched_at or utc_now()
        saved: dict[uuid.UUID, PlayerRating] = {}

        for player_id in ordered_ids:
            upd = updates_by_player_id[player_id]
            row = existing.get(player_id)
            if row is None:
                row = PlayerRating(
                    community_id=community_id,
                    player_id=player_id,
                    mu=float(upd.mu),
                    sigma=float(upd.sigma),
                    games_played=1,
                    last_match_at=now_ts,
                )
                try:
                    async with self.session.begin_nested():
                        self.session.add(row)
                        await self.session.flush()
                except IntegrityError:
                    logger.debug(
                        "Concurrent insert for PlayerRating community_id=%s player_id=%s; reloading",
                        community_id,
                        player_id,
                    )
                    refetched = await self.get_by_community_and_players(
                        community_id,
                        [player_id],
                        for_update=True,
                    )
                    row = refetched[player_id]
                    row.mu = float(upd.mu)
                    row.sigma = float(upd.sigma)
                    row.games_played = max(0, int(row.games_played or 0)) + 1
                    row.last_match_at = now_ts
                    row.updated_at = utc_now()
            else:
                row.mu = float(upd.mu)
                row.sigma = float(upd.sigma)
                row.games_played = max(0, int(row.games_played or 0)) + 1
                row.last_match_at = now_ts
                row.updated_at = utc_now()
            saved[player_id] = row

        await self.session.flush()
        return saved

    async def set_ratings(
        self,
        community_id: uuid.UUID,
        ratings_by_player_id: dict[uuid.UUID, tuple[float, float, int]],
        *,
        matched_at: datetime | None = None,
    ) -> dict[uuid.UUID, PlayerRating]:
        """Устанавливает итоговые (mu, sigma, games_played) для игроков при полном пересчёте."""
        if not ratings_by_player_id:
            return {}

        ordered_ids = sorted(ratings_by_player_id.keys(), key=str)
        existing = await self.get_by_community_and_players(
            community_id,
            ordered_ids,
            for_update=True,
        )
        now_ts = matched_at or utc_now()
        saved: dict[uuid.UUID, PlayerRating] = {}

        for player_id in ordered_ids:
            mu_val, sigma_val, games_count = ratings_by_player_id[player_id]
            clean_games = max(0, int(games_count))
            row = existing.get(player_id)
            if row is None:
                row = PlayerRating(
                    community_id=community_id,
                    player_id=player_id,
                    mu=float(mu_val),
                    sigma=float(sigma_val),
                    games_played=clean_games,
                    last_match_at=now_ts if clean_games > 0 else None,
                )
                try:
                    async with self.session.begin_nested():
                        self.session.add(row)
                        await self.session.flush()
                except IntegrityError:
                    refetched = await self.get_by_community_and_players(
                        community_id,
                        [player_id],
                        for_update=True,
                    )
                    row = refetched[player_id]
                    row.mu = float(mu_val)
                    row.sigma = float(sigma_val)
                    row.games_played = clean_games
                    row.last_match_at = now_ts if clean_games > 0 else row.last_match_at
                    row.updated_at = utc_now()
            else:
                row.mu = float(mu_val)
                row.sigma = float(sigma_val)
                row.games_played = clean_games
                if clean_games > 0:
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
        unique_ids = _unique_uuids(player_ids)
        existing = await self.get_by_community_and_players(community_id, unique_ids)
        result: dict[uuid.UUID, tuple[float, float]] = {}
        for pid in unique_ids:
            row = existing.get(pid)
            if row is not None:
                result[pid] = (float(row.mu), float(row.sigma))
            else:
                result[pid] = (DEFAULT_MU, DEFAULT_SIGMA)
        return result
