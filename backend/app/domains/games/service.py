from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError, ConflictError, NotFoundError
from backend.app.domains.auth.service import AuthService
from backend.app.domains.communities.repository import CommunitiesRepository
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.models import Game, GameSignup, GameStatus, SignupStatus
from backend.app.domains.games.repository import GamesRepository
from backend.app.domains.games.schemas import (
    GameCreateRequest,
    GameResponse,
    GameUpdateRequest,
    SetResultRequest,
)
from backend.app.domains.trueskill.schemas import RatingPlayer, SetMatchOutcome, TeamBalanceResult
from backend.app.domains.trueskill.service import TrueSkillBalancer


def _normalize_time_window(
    game_date: date,
    start_time: time | None,
    end_time: time | None,
    fallback_start: time | None = None,
) -> tuple[time, time]:
    resolved_start = start_time or fallback_start or time(19, 0)
    resolved_end = end_time
    if resolved_end is None or resolved_end <= resolved_start:
        end_dt = datetime.combine(game_date, resolved_start) + timedelta(hours=2)
        resolved_end = time(23, 59, 59) if end_dt.date() != game_date else end_dt.time()
    return resolved_start, resolved_end


class GamesService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = GamesRepository(session)
        self.communities_repo = CommunitiesRepository(session)
        self.communities_service = CommunitiesService(session)
        self.auth_service = AuthService(session)
        self.balancer = TrueSkillBalancer()

    async def get_game_or_404(self, game_id: uuid.UUID, *, for_update: bool = False) -> Game:
        if for_update:
            stmt = select(Game).where(Game.id == game_id).with_for_update()
            game = (await self.session.execute(stmt)).scalar_one_or_none()
        else:
            game = await self.repo.get_by_id(game_id)
        if game is None:
            raise NotFoundError("Game not found")
        return game

    async def _resolve_player_id(
        self,
        community_id: uuid.UUID,
        user_id: uuid.UUID,
        display_name: str,
        tg_user_id: int,
        username: str | None,
    ) -> uuid.UUID:
        row = (
            await self.session.execute(
                select(GameSignup.player_id).where(
                    GameSignup.community_id == community_id,
                    GameSignup.game_id == GameSignup.game_id,
                ).limit(0)
            )
        ).first()
        _ = row

        from sqlalchemy import text

        existing_row = (
            await self.session.execute(
                text(
                    """
                    SELECT id FROM public.players
                    WHERE community_id = :community_id AND user_id = :user_id
                    LIMIT 1
                    """
                ),
                {"community_id": community_id, "user_id": user_id},
            )
        ).first()
        if existing_row is not None:
            return existing_row.id

        created = (
            await self.session.execute(
                text(
                    """
                    INSERT INTO public.players (
                        community_id, user_id, telegram_id, telegram_username, name, is_active
                    )
                    VALUES (
                        :community_id, :user_id, :telegram_id, :telegram_username, :name, true
                    )
                    RETURNING id
                    """
                ),
                {
                    "community_id": community_id,
                    "user_id": user_id,
                    "telegram_id": tg_user_id,
                    "telegram_username": username,
                    "name": display_name,
                },
            )
        ).one()
        return created.id

    async def to_game_response(
        self,
        game: Game,
        *,
        signups_count: int | None = None,
    ) -> GameResponse:
        resolved_count = (
            signups_count
            if signups_count is not None
            else await self.repo.count_signups(game.id)
        )
        data = GameResponse.model_validate(game)
        if hasattr(data, "signups_count"):
            data.signups_count = resolved_count
        return data

    async def create_game(self, tg_user_id: int, payload: GameCreateRequest) -> GameResponse:
        community = await self.communities_service.get_community_or_404(payload.community_id)
        await self.communities_service.ensure_manager(payload.community_id, tg_user_id)

        game_date = getattr(payload, "game_date", None) or (
            payload.starts_at.date()
            if getattr(payload, "starts_at", None) is not None
            else datetime.now().astimezone().date()
        )
        raw_start = getattr(payload, "start_time", None) or (
            payload.starts_at.timetz().replace(tzinfo=None)
            if getattr(payload, "starts_at", None) is not None
            else None
        )
        start_time, end_time = _normalize_time_window(
            game_date=game_date,
            start_time=raw_start,
            end_time=getattr(payload, "end_time", None),
            fallback_start=getattr(community, "default_start_time", None),
        )

        player_limit = (
            getattr(payload, "player_limit", None)
            or getattr(payload, "max_players", None)
            or getattr(community, "default_player_limit", 18)
            or 18
        )
        entry_fee = (
            getattr(payload, "entry_fee", None)
            if getattr(payload, "entry_fee", None) is not None
            else Decimal("0.00")
        )
        payment_details = (
            (
                getattr(payload, "payment_details", None)
                or getattr(payload, "payment_recipient", None)
                or ""
            ).strip()
        )
        organizer_name = (getattr(payload, "organizer_name", None) or "").strip()
        venue_id = getattr(payload, "venue_id", None) or getattr(
            community, "default_venue_id", None
        )

        game = await self.repo.create_game(
            community_id=payload.community_id,
            venue_id=venue_id,
            title=payload.title.strip(),
            game_date=game_date,
            start_time=start_time,
            end_time=end_time,
            entry_fee=entry_fee,
            player_limit=player_limit,
            organizer_name=organizer_name,
            payment_details=payment_details,
            status=GameStatus.OPEN.value,
        )
        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game, signups_count=0)

    async def list_community_games(
        self,
        community_id: uuid.UUID,
        tg_user_id: int,
    ) -> list[GameResponse]:
        await self.communities_service.ensure_member(community_id, tg_user_id)
        games = await self.repo.list_by_community(community_id)
        counts = await self.repo.count_signups_by_games([g.id for g in games])
        return [
            await self.to_game_response(g, signups_count=counts.get(g.id, 0))
            for g in games
        ]

    async def update_game(
        self,
        game_id: uuid.UUID,
        tg_user_id: int,
        payload: GameUpdateRequest,
    ) -> GameResponse:
        game = await self.get_game_or_404(game_id)
        await self.communities_service.ensure_manager(game.community_id, tg_user_id)

        if payload.title is not None:
            game.title = payload.title.strip()
        if getattr(payload, "venue_id", None) is not None:
            game.venue_id = payload.venue_id
        if getattr(payload, "game_date", None) is not None:
            game.game_date = payload.game_date
        if getattr(payload, "start_time", None) is not None:
            game.start_time = payload.start_time
        if getattr(payload, "end_time", None) is not None:
            game.end_time = payload.end_time
        if game.end_time <= game.start_time:
            raise AppError("INVALID_TIME_RANGE", "end_time must be after start_time")
        if getattr(payload, "entry_fee", None) is not None:
            game.entry_fee = payload.entry_fee
        if getattr(payload, "player_limit", None) is not None:
            game.player_limit = payload.player_limit
        if getattr(payload, "organizer_name", None) is not None:
            game.organizer_name = payload.organizer_name.strip()
        if getattr(payload, "payment_details", None) is not None:
            game.payment_details = payload.payment_details.strip()
        elif getattr(payload, "payment_recipient", None) is not None:
            game.payment_details = (payload.payment_recipient or "").strip()
        if payload.status is not None:
            game.status = (
                payload.status.value
                if isinstance(payload.status, GameStatus)
                else str(payload.status)
            )

        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game)

    async def signup(self, game_id: uuid.UUID, tg_user_id: int) -> GameSignup:
        game = await self.get_game_or_404(game_id, for_update=True)
        await self.communities_service.ensure_member(game.community_id, tg_user_id)
        user = await self.auth_service.get_or_create_by_tg_user_id(tg_user_id)

        display_name = (
            getattr(user, "first_name", None)
            or getattr(user, "username", None)
            or f"Player {tg_user_id}"
        )
        player_id = await self._resolve_player_id(
            community_id=game.community_id,
            user_id=user.id,
            display_name=display_name,
            tg_user_id=tg_user_id,
            username=getattr(user, "username", None),
        )

        if game.status != GameStatus.OPEN.value:
            raise ConflictError("Signups are closed for this game")

        existing = await self.repo.get_signup(game_id, player_id, include_cancelled=False)
        if existing is not None:
            return existing

        confirmed_count = await self.repo.count_signups(game_id)
        if confirmed_count >= game.player_limit:
            raise ConflictError(f"Game capacity ({game.player_limit}) reached")

        game_signup = await self.repo.add_signup(
            game_id=game_id,
            community_id=game.community_id,
            player_id=player_id,
            signup_status=SignupStatus.CONFIRMED.value,
        )
        await self.session.commit()
        await self.session.refresh(game_signup)
        return game_signup

    async def cancel_signup(self, game_id: uuid.UUID, tg_user_id: int) -> None:
        game = await self.get_game_or_404(game_id, for_update=True)
        if game.status != GameStatus.OPEN.value:
            raise ConflictError("Cannot cancel signup after game starts or closes")

        user = await self.auth_service.get_or_create_by_tg_user_id(tg_user_id)
        display_name = (
            getattr(user, "first_name", None)
            or getattr(user, "username", None)
            or f"Player {tg_user_id}"
        )
        player_id = await self._resolve_player_id(
            community_id=game.community_id,
            user_id=user.id,
            display_name=display_name,
            tg_user_id=tg_user_id,
            username=getattr(user, "username", None),
        )

        game_signup = await self.repo.get_signup(game_id, player_id, include_cancelled=False)
        if game_signup is None:
            raise NotFoundError("Signup not found")

        await self.repo.delete_signup(game_signup)
        await self.session.commit()

    async def balance_teams(self, game_id: uuid.UUID, tg_user_id: int) -> TeamBalanceResult:
        game = await self.get_game_or_404(game_id)
        await self.communities_service.ensure_manager(game.community_id, tg_user_id)

        signups = await self.repo.list_signups(game_id)
        if len(signups) < 3:
            raise AppError("INVALID_STATE", "At least 3 players are required to form 3 teams")

        rating_players = [
            RatingPlayer(user_id=s.player_id, mu=25.0, sigma=8.333)
            for s in signups
        ]
        balanced = self.balancer.balance_three_teams(rating_players)
        await self.session.commit()
        return balanced

    async def record_set_result(
        self,
        game_id: uuid.UUID,
        tg_user_id: int,
        payload: SetResultRequest,
    ) -> GameResponse:
        game = await self.get_game_or_404(game_id, for_update=True)
        await self.communities_service.ensure_manager(game.community_id, tg_user_id)

        if payload.score_a == payload.score_b:
            raise AppError("INVALID_SCORE", "Set cannot end in a tie")

        all_uids = list(dict.fromkeys(payload.team_a_user_ids + payload.team_b_user_ids))
        players_by_id = {
            uid: RatingPlayer(user_id=uid, mu=25.0, sigma=8.333)
            for uid in all_uids
        }

        self.balancer.update_after_set(
            players_by_id=players_by_id,
            outcome=SetMatchOutcome(
                team_a_user_ids=payload.team_a_user_ids,
                team_b_user_ids=payload.team_b_user_ids,
                score_a=payload.score_a,
                score_b=payload.score_b,
            ),
        )

        game.status = GameStatus.CLOSED.value
        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game)