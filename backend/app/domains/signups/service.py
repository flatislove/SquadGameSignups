from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.signups.repository import SignupsRepository
from backend.app.domains.signups.schemas import SignupGamePagePayload, SignupGroupGame


class SignupsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = SignupsRepository(session)

    async def get_available_games(
        self,
        *,
        user_id: UUID,
        community_id: UUID | None = None,
    ) -> list[SignupGroupGame]:
        target_ids = [community_id] if community_id is not None else await self.repo.get_active_community_ids()
        return await self.repo.list_available_games(target_ids)

    async def get_game_details(
        self,
        *,
        game_id: UUID,
        user_id: UUID,
        tg_user_id: int,
    ) -> SignupGamePagePayload:
        loaded = await self.repo.get_game_context(game_id)
        if not loaded:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, community, venue = loaded
        signups = await self.repo.list_game_signups(game.id)
        game_dto = SignupGroupGame(
            id=game.id,
            title=game.title or community.title,
            community_name=community.title,
            venue_name=venue.name if venue else "Площадка не указана",
            game_date=game.game_date,
            start_time=game.start_time,
            end_time=game.end_time,
            entry_fee=game.entry_fee,
            organizer_name=game.organizer_name,
            payment_details=game.payment_details,
            player_limit=game.player_limit,
            signups_count=len(signups),
        )

        return SignupGamePagePayload(
            game=game_dto,
            signups=signups,
            current_tg_user_id=tg_user_id,
        )

    async def signup_for_game(
        self,
        *,
        game_id: UUID,
        user_id: UUID,
        tg_user_id: int,
        telegram_username: str | None,
        display_name: str,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, community, _ = loaded
        if game.status != "open":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Запись на эту игру закрыта",
            )

        player = await self.repo.get_or_create_player(
            community_id=community.id,
            user_id=user_id,
            telegram_id=tg_user_id,
            telegram_username=telegram_username,
            display_name=display_name,
        )

        existing = await self.repo.get_active_signup_by_player(game.id, player.id)
        if existing:
            return

        active_count = await self.repo.count_active_signups(game.id)
        if active_count >= game.player_limit:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Свободных мест больше нет",
            )

        await self.repo.create_signup(
            game_id=game.id,
            community_id=community.id,
            player_id=player.id,
        )
        await self.session.commit()

    async def cancel_signup(
        self,
        *,
        game_id: UUID,
        user_id: UUID,
        tg_user_id: int,
        telegram_username: str | None,
        display_name: str,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, community, _ = loaded
        player = await self.repo.get_or_create_player(
            community_id=community.id,
            user_id=user_id,
            telegram_id=tg_user_id,
            telegram_username=telegram_username,
            display_name=display_name,
        )

        await self.repo.cancel_signup(game.id, player.id)
        await self.session.commit()

    async def mark_signup_paid(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        user_id: UUID,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id)
        if not loaded:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, _, _ = loaded
        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Запись участника не найдена",
            )

        signup.payment_status = "approved"
        signup.updated_at = datetime.now(timezone.utc)
        await self.session.commit()