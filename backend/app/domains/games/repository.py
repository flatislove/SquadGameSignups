from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.auth.models import User
from backend.app.domains.games.models import Game, GameSignup, GameStatus


class GamesRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, game_id: int) -> Game | None:
        stmt = select(Game).where(Game.id == game_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_community(self, community_id: int) -> list[Game]:
        stmt = (
            select(Game)
            .where(Game.community_id == community_id)
            .order_by(Game.starts_at.desc(), Game.id.desc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create_game(
        self,
        *,
        community_id: int,
        title: str,
        starts_at: datetime,
        max_players: int,
        points_to_win: int,
        payment_recipient: str | None,
    ) -> Game:
        game = Game(
            community_id=community_id,
            title=title,
            starts_at=starts_at,
            max_players=max_players,
            points_to_win=points_to_win,
            allow_substitutions=False,
            allow_player_bench_exclusion=False,
            payment_recipient=payment_recipient,
            status=GameStatus.OPEN,
        )
        self.session.add(game)
        await self.session.flush()
        return game

    async def count_signups(self, game_id: int) -> int:
        stmt = select(func.count(GameSignup.id)).where(GameSignup.game_id == game_id)
        result = await self.session.execute(stmt)
        return int(result.scalar_one() or 0)

    async def get_signup(self, game_id: int, user_id: int) -> GameSignup | None:
        stmt = select(GameSignup).where(
            GameSignup.game_id == game_id,
            GameSignup.user_id == user_id,
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_signups(self, game_id: int) -> list[GameSignup]:
        stmt = (
            select(GameSignup)
            .where(GameSignup.game_id == game_id)
            .order_by(GameSignup.signed_up_at.asc(), GameSignup.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def add_signup(self, game_id: int, user_id: int) -> GameSignup:
        signup = GameSignup(game_id=game_id, user_id=user_id)
        self.session.add(signup)
        await self.session.flush()
        return signup

    async def delete_signup(self, signup: GameSignup) -> None:
        await self.session.delete(signup)
        await self.session.flush()

    async def get_users_by_ids(self, user_ids: list[int]) -> dict[int, User]:
        if not user_ids:
            return {}
        stmt = select(User).where(User.id.in_(user_ids))
        result = await self.session.execute(stmt)
        return {u.id: u for u in result.scalars().all()}