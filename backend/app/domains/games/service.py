from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError, ConflictError, NotFoundError
from backend.app.domains.communities.repository import CommunitiesRepository
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.models import Game, GameSignup, GameStatus
from backend.app.domains.games.repository import GamesRepository
from backend.app.domains.games.schemas import (
    GameCreateRequest,
    GameResponse,
    GameUpdateRequest,
    SetResultRequest,
)
from backend.app.domains.trueskill.schemas import RatingPlayer, SetMatchOutcome, TeamBalanceResult
from backend.app.domains.trueskill.service import TrueSkillBalancer


class GamesService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = GamesRepository(session)
        self.communities_repo = CommunitiesRepository(session)
        self.communities_service = CommunitiesService(session)
        self.balancer = TrueSkillBalancer()

    async def get_game_or_404(self, game_id: int) -> Game:
        game = await self.repo.get_by_id(game_id)
        if game is None:
            raise NotFoundError("Game not found")
        return game

    async def to_game_response(self, game: Game) -> GameResponse:
        count = await self.repo.count_signups(game.id)
        data = GameResponse.model_validate(game)
        data.signups_count = count
        return data

    async def create_game(self, user_id: int, payload: GameCreateRequest) -> GameResponse:
        community = await self.communities_service.get_community_or_404(payload.community_id)
        await self.communities_service.ensure_manager(payload.community_id, user_id)

        recipient = (
            payload.payment_recipient.strip()
            if payload.payment_recipient and payload.payment_recipient.strip()
            else community.default_recipient
        )

        game = await self.repo.create_game(
            community_id=payload.community_id,
            title=payload.title.strip(),
            starts_at=payload.starts_at,
            max_players=payload.max_players,
            points_to_win=payload.points_to_win,
            payment_recipient=recipient,
        )
        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game)

    async def list_community_games(self, community_id: int, user_id: int) -> list[GameResponse]:
        await self.communities_service.ensure_member(community_id, user_id)
        games = await self.repo.list_by_community(community_id)
        return [await self.to_game_response(g) for g in games]

    async def update_game(self, game_id: int, user_id: int, payload: GameUpdateRequest) -> GameResponse:
        game = await self.get_game_or_404(game_id)
        await self.communities_service.ensure_manager(game.community_id, user_id)

        if payload.title is not None:
            game.title = payload.title.strip()
        if payload.starts_at is not None:
            game.starts_at = payload.starts_at
        if payload.payment_recipient is not None:
            game.payment_recipient = payload.payment_recipient.strip() or None
        if payload.status is not None:
            game.status = payload.status

        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game)

    async def signup(self, game_id: int, user_id: int) -> GameSignup:
        game = await self.get_game_or_404(game_id)
        await self.communities_service.ensure_member(game.community_id, user_id)

        if game.status != GameStatus.OPEN:
            raise ConflictError("Signups are closed for this game")

        existing = await self.repo.get_signup(game_id, user_id)
        if existing is not None:
            return existing

        current_count = await self.repo.count_signups(game_id)
        if current_count >= game.max_players:
            raise ConflictError(f"Game capacity ({game.max_players}) reached")

        signup = await self.repo.add_signup(game_id, user_id)
        await self.session.commit()
        await self.session.refresh(signup)
        return signup

    async def cancel_signup(self, game_id: int, user_id: int) -> None:
        game = await self.get_game_or_404(game_id)
        if game.status != GameStatus.OPEN:
            raise ConflictError("Cannot cancel signup after teams are balanced or game finished")

        signup = await self.repo.get_signup(game_id, user_id)
        if signup is None:
            raise NotFoundError("Signup not found")

        await self.repo.delete_signup(signup)
        await self.session.commit()

    async def balance_teams(self, game_id: int, user_id: int) -> TeamBalanceResult:
        game = await self.get_game_or_404(game_id)
        await self.communities_service.ensure_manager(game.community_id, user_id)

        signups = await self.repo.list_signups(game_id)
        if len(signups) < 3:
            raise AppError("INVALID_STATE", "At least 3 players are required to form 3 teams")

        user_ids = [s.user_id for s in signups]
        users_map = await self.repo.get_users_by_ids(user_ids)

        rating_players = [
            RatingPlayer(
                user_id=uid,
                mu=users_map[uid].trueskill_mu if uid in users_map else 25.0,
                sigma=users_map[uid].trueskill_sigma if uid in users_map else 8.333,
            )
            for uid in user_ids
        ]

        balanced = self.balancer.balance_three_teams(rating_players)

        team_by_user: dict[int, int] = {}
        for t_idx, team_uids in enumerate(balanced.teams):
            for uid in team_uids:
                team_by_user[uid] = t_idx

        for s in signups:
            s.team_index = team_by_user.get(s.user_id)

        game.balanced_teams = balanced.teams
        game.status = GameStatus.TEAMS_BALANCED

        await self.session.commit()
        return balanced

    async def record_set_result(
        self,
        game_id: int,
        user_id: int,
        payload: SetResultRequest,
    ) -> GameResponse:
        game = await self.get_game_or_404(game_id)
        await self.communities_service.ensure_manager(game.community_id, user_id)

        if payload.score_a == payload.score_b:
            raise AppError("INVALID_SCORE", "Set cannot end in a tie")

        all_uids = list(dict.fromkeys(payload.team_a_user_ids + payload.team_b_user_ids))
        users_map = await self.repo.get_users_by_ids(all_uids)

        players_by_id = {
            uid: RatingPlayer(
                user_id=uid,
                mu=users_map[uid].trueskill_mu,
                sigma=users_map[uid].trueskill_sigma,
            )
            for uid in all_uids
            if uid in users_map
        }

        updated_map = self.balancer.update_after_set(
            players_by_id=players_by_id,
            outcome=SetMatchOutcome(
                team_a_user_ids=payload.team_a_user_ids,
                team_b_user_ids=payload.team_b_user_ids,
                score_a=payload.score_a,
                score_b=payload.score_b,
            ),
        )

        for uid, upd in updated_map.items():
            user = users_map.get(uid)
            if user is not None:
                user.trueskill_mu = upd.mu
                user.trueskill_sigma = upd.sigma
                user.games_played += 1

        game.status = GameStatus.COMPLETED
        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game)