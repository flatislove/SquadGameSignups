from __future__ import annotations

import uuid
from datetime import date, time

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.games.models import Game, GameSignup, GameStatus
from backend.app.domains.players.models import Player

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
            GameSignup.signup_status != "cancelled",
        )
        result = await self.session.execute(stmt)
        return int(result.scalar_one() or 0)

    async def count_signups_by_games(self, game_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
        if not game_ids:
            return {}
        stmt = (
            select(GameSignup.game_id, func.count(GameSignup.id))
            .where(
                GameSignup.game_id.in_(game_ids),
                GameSignup.signup_status != "cancelled",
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
                GameSignup.signup_status != "cancelled",
            )
            .order_by(GameSignup.created_at.asc(), GameSignup.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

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
