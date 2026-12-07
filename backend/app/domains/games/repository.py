from __future__ import annotations

import uuid
from datetime import date, time
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.games.models import Game, GameSignup, GameStatus, SignupStatus


class GamesRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, game_id: uuid.UUID) -> Game | None:
        stmt = select(Game).where(Game.id == game_id)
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
        player_limit: int = 18,
        entry_fee: Decimal = Decimal("0.00"),
        venue_id: uuid.UUID | None = None,
        organizer_name: str = "",
        payment_details: str = "",
        status: str = GameStatus.OPEN.value,
    ) -> Game:
        game = Game(
            community_id=community_id,
            venue_id=venue_id,
            title=title,
            game_date=game_date,
            start_time=start_time,
            end_time=end_time,
            entry_fee=entry_fee,
            player_limit=player_limit,
            organizer_name=organizer_name,
            payment_details=payment_details,
            status=status,
        )
        self.session.add(game)
        await self.session.flush()
        return game

    async def update_game(self, game: Game, **values: Any) -> Game:
        for key, value in values.items():
            if value is not None and hasattr(game, key):
                setattr(game, key, value)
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
        stmt = (
            select(GameSignup.game_id, func.count(GameSignup.id))
            .where(
                GameSignup.game_id.in_(game_ids),
                GameSignup.signup_status != SignupStatus.CANCELLED.value,
            )
            .group_by(GameSignup.game_id)
        )
        result = await self.session.execute(stmt)
        return {game_id: int(cnt) for game_id, cnt in result.all()}

    async def get_signup(
        self,
        game_id: uuid.UUID,
        player_id: uuid.UUID,
        *,
        include_cancelled: bool = False,
    ) -> GameSignup | None:
        conditions = [
            GameSignup.game_id == game_id,
            GameSignup.player_id == player_id,
        ]
        if not include_cancelled:
            conditions.append(GameSignup.signup_status != SignupStatus.CANCELLED.value)
        stmt = select(GameSignup).where(*conditions)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_signups(self, game_id: uuid.UUID) -> list[GameSignup]:
        stmt = (
            select(GameSignup)
            .where(
                GameSignup.game_id == game_id,
                GameSignup.signup_status != SignupStatus.CANCELLED.value,
            )
            .order_by(GameSignup.created_at.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def add_signup(
        self,
        game_id: uuid.UUID,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        signup_status: str = SignupStatus.CONFIRMED.value,
    ) -> GameSignup:
        existing = await self.get_signup(game_id, player_id, include_cancelled=True)
        if existing is not None:
            if hasattr(existing, "community_id"):
                existing.community_id = community_id
            existing.signup_status = signup_status
            await self.session.flush()
            return existing

        signup_kwargs: dict[str, Any] = {
            "game_id": game_id,
            "player_id": player_id,
            "signup_status": signup_status,
        }
        if hasattr(GameSignup, "community_id"):
            signup_kwargs["community_id"] = community_id

        signup = GameSignup(**signup_kwargs)
        self.session.add(signup)
        await self.session.flush()
        return signup

    async def delete_signup(self, signup: GameSignup) -> None:
        signup.signup_status = SignupStatus.CANCELLED.value
        await self.session.flush()