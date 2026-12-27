from __future__ import annotations

import logging
import uuid
from datetime import date, time
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.games.models import Game, GameSignup, GameStatus, SignupStatus
from backend.app.domains.players.models import Player

logger = logging.getLogger(__name__)
_UNSET = object()


class GamesRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, game_id: uuid.UUID) -> Game | None:
        stmt = select(Game).where(Game.id == game_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_id_for_update(self, game_id: uuid.UUID) -> Game | None:
        stmt = select(Game).where(Game.id == game_id).with_for_update()
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_community(self, community_id: uuid.UUID) -> list[Game]:
        stmt = (
            select(Game)
            .where(Game.community_id == community_id)
            .order_by(Game.game_date.desc(), Game.start_time.desc(), Game.created_at.desc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create_game(
        self,
        *,
        community_id: uuid.UUID,
        title: str,
        game_date: date,
        start_time: time,
        end_time: time,
        preset_id: uuid.UUID | None = None,
        venue_id: uuid.UUID | None = None,
        status: str = GameStatus.OPEN.value,
    ) -> Game:
        clean_title = (title or "").strip() or "Game"
        game = Game(
            community_id=community_id,
            preset_id=preset_id,
            venue_id=venue_id,
            title=clean_title,
            game_date=game_date,
            start_time=start_time,
            end_time=end_time,
            status=status,
        )
        self.session.add(game)
        await self.session.flush()
        return game

    async def update_game(self, game: Game, **values: object) -> Game:
        changed = False
        for key, value in values.items():
            if value is not _UNSET and hasattr(game, key):
                setattr(game, key, value)
                changed = True
        if changed and hasattr(game, "updated_at"):
            setattr(game, "updated_at", utc_now())
        await self.session.flush()
        return game

    async def count_signups(self, game_id: uuid.UUID) -> int:
        stmt = select(func.count(GameSignup.id)).where(
            GameSignup.game_id == game_id,
            GameSignup.signup_status != SignupStatus.CANCELLED.value,
        )
        result = await self.session.execute(stmt)
        return int(result.scalar_one() or 0)

    async def count_signups_by_games(self, game_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
        if not game_ids:
            return {}
        unique_ids = list(dict.fromkeys(game_ids))
        stmt = (
            select(GameSignup.game_id, func.count(GameSignup.id))
            .where(
                GameSignup.game_id.in_(unique_ids),
                GameSignup.signup_status != SignupStatus.CANCELLED.value,
            )
            .group_by(GameSignup.game_id)
        )
        result = await self.session.execute(stmt)
        return {game_id: int(cnt) for game_id, cnt in result.all()}

    async def list_signups(self, game_id: uuid.UUID) -> list[GameSignup]:
        stmt = (
            select(GameSignup)
            .where(
                GameSignup.game_id == game_id,
                GameSignup.signup_status != SignupStatus.CANCELLED.value,
            )
            .order_by(GameSignup.created_at.asc(), GameSignup.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def list_confirmed_signups(self, game_id: uuid.UUID) -> list[GameSignup]:
        stmt = (
            select(GameSignup)
            .where(
                GameSignup.game_id == game_id,
                GameSignup.signup_status == SignupStatus.CONFIRMED.value,
            )
            .order_by(GameSignup.created_at.asc(), GameSignup.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def list_finished_matches_for_game(self, game_id: uuid.UUID) -> list[dict[str, Any]]:
        try:
            async with self.session.begin_nested():
                rows = (
                    await self.session.execute(
                        text(
                            """
                            SELECT
                                id,
                                team_a_id,
                                team_b_id,
                                team_a_score,
                                team_b_score,
                                match_order
                            FROM public.game_matches
                            WHERE game_id = CAST(:game_id AS uuid)
                              AND COALESCE(match_status, 'finished') = 'finished'
                            ORDER BY match_order ASC NULLS LAST, created_at ASC, id ASC
                            """
                        ),
                        {"game_id": str(game_id)},
                    )
                ).mappings().all()
                return [dict(r) for r in rows]
        except Exception as exc:
            logger.debug("Could not load finished matches for game %s: %s", game_id, exc)
            return []

    async def get_players_by_ids(
        self,
        community_id: uuid.UUID,
        player_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, Player]:
        if not player_ids:
            return {}
        unique_ids = list(dict.fromkeys(player_ids))
        stmt = select(Player).where(
            Player.community_id == community_id,
            Player.id.in_(unique_ids),
        )
        result = await self.session.execute(stmt)
        return {player.id: player for player in result.scalars().all()}
