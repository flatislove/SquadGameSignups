from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

from sqlalchemy import bindparam, text
from sqlalchemy.dialects.postgresql import ARRAY as PG_ARRAY
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError, ConflictError, NotFoundError
from backend.app.core.time import utc_now
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.models import Game, GameStatus
from backend.app.domains.games.presets import (
    load_presets_by_community,
    resolve_community_preset,
)
from backend.app.domains.games.repository import GamesRepository
from backend.app.domains.games.schemas import (
    GameCreateRequest,
    GameResponse,
    GameUpdateRequest,
    SetResultRequest,
)
from backend.app.domains.signups.schemas import SignupParticipant
from backend.app.domains.signups.service import SignupsService
from backend.app.domains.trueskill.repository import TrueSkillRepository
from backend.app.domains.trueskill.schemas import (
    GameRatingRecalculateRequest,
    RatingPlayer,
    SetMatchOutcome,
    TeamBalanceResult,
    UpdatedRating,
)
from backend.app.domains.trueskill.service import (
    DEFAULT_MU,
    DEFAULT_SIGMA,
    TrueSkillBalancer,
)
from backend.app.domains.venues.repository import VenuesRepository

_RATING_AFFECTING_UPDATE_KEYS = frozenset(
    {"game_date", "start_time", "end_time", "status"}
)


def _normalize_time_window(
    game_date: date,
    start_time: time | None,
    end_time: time | None,
    fallback_start: time | None = None,
    fallback_end: time | None = None,
) -> tuple[time, time]:
    resolved_start = start_time or fallback_start or time(19, 0)
    resolved_end = end_time or fallback_end
    if resolved_end is None or resolved_end <= resolved_start:
        end_dt = datetime.combine(game_date, resolved_start) + timedelta(hours=2)
        resolved_end = (
            time(23, 59, 59) if end_dt.date() != game_date else end_dt.time()
        )
    return resolved_start, resolved_end


def _to_updated_rating(updated: Any) -> UpdatedRating:
    if isinstance(updated, UpdatedRating):
        return updated
    return UpdatedRating(
        user_id=updated.user_id,
        mu=float(updated.mu),
        sigma=float(updated.sigma),
        delta_mu=float(getattr(updated, "delta_mu", 0.0)),
    )


def _parse_optional_decimal(value: Any) -> Decimal | None:
    if value is None:
        return None
    if isinstance(value, Decimal):
        return value if value.is_finite() else None
    try:
        parsed = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        return None
    return parsed if parsed.is_finite() else None


class GamesService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = GamesRepository(session)
        self.venues_repo = VenuesRepository(session)
        self.auth_repo = AuthRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)
        self.ratings_repo = TrueSkillRepository(session)
        self.balancer = TrueSkillBalancer()

    async def _validate_venue_in_community(
        self,
        community_id: uuid.UUID,
        venue_id: uuid.UUID | None,
    ) -> None:
        if venue_id is None:
            return
        venue = await self.venues_repo.get_by_id_in_community(community_id, venue_id)
        if venue is None:
            raise NotFoundError("Venue not found in community")

    async def _resolve_actor_user_id(self, tg_user_id: int) -> uuid.UUID | None:
        user = await self.auth_repo.get_by_tg_user_id(tg_user_id)
        return getattr(user, "id", None) if user is not None else None

    async def _validate_lineup_and_score(
        self,
        community_id: uuid.UUID,
        team_a_user_ids: list[UUID],
        team_b_user_ids: list[UUID],
        score_a: int,
        score_b: int,
    ) -> list[UUID]:
        if not team_a_user_ids or not team_b_user_ids:
            raise AppError(
                "INVALID_LINEUP", "Both teams must have at least one player"
            )
        if set(team_a_user_ids) & set(team_b_user_ids):
            raise AppError(
                "INVALID_LINEUP",
                "Player cannot belong to both teams in the same set",
            )
        if score_a == score_b:
            raise AppError("INVALID_SCORE", "Set cannot end in a tie")

        all_uids = list(dict.fromkeys(team_a_user_ids + team_b_user_ids))
        players_in_community = await self.repo.get_players_by_ids(
            community_id, all_uids
        )
        if len(players_in_community) != len(all_uids):
            raise AppError(
                "INVALID_LINEUP",
                "All lineup players must belong to the game's community",
            )
        return all_uids

    async def recalculate_community_trueskill(
        self,
        community_id: uuid.UUID,
        *,
        matched_at: datetime | None = None,
    ) -> None:
        """Полный хронологический пересчёт TrueSkill по всем участникам сообщества."""
        player_rows = (
            await self.session.execute(
                text(
                    """
                    SELECT id
                    FROM public.players
                    WHERE community_id = CAST(:community_id AS uuid)
                    ORDER BY created_at ASC, id ASC
                    """
                ),
                {"community_id": str(community_id)},
            )
        ).mappings().all()

        if not player_rows:
            return

        all_player_ids: list[UUID] = [row["id"] for row in player_rows]
        players_by_id: dict[UUID, RatingPlayer] = {
            pid: RatingPlayer(user_id=pid, mu=DEFAULT_MU, sigma=DEFAULT_SIGMA)
            for pid in all_player_ids
        }
        games_played_map: dict[UUID, int] = {pid: 0 for pid in all_player_ids}
        wins_map: dict[UUID, int] = {pid: 0 for pid in all_player_ids}
        losses_map: dict[UUID, int] = {pid: 0 for pid in all_player_ids}

        match_rows = (
            await self.session.execute(
                text(
                    """
                    SELECT
                        gm.id AS match_id,
                        gm.game_id,
                        gm.team_a_id,
                        gm.team_b_id,
                        gm.team_a_score,
                        gm.team_b_score,
                        gm.match_order
                    FROM public.game_matches gm
                    JOIN public.games g ON g.id = gm.game_id
                    WHERE g.community_id = CAST(:community_id AS uuid)
                      AND gm.match_status::text = 'finished'
                      AND gm.team_a_score <> gm.team_b_score
                    ORDER BY
                        g.game_date ASC NULLS LAST,
                        g.start_time ASC NULLS LAST,
                        g.created_at ASC,
                        gm.match_order ASC,
                        gm.created_at ASC,
                        gm.id ASC
                    """
                ),
                {"community_id": str(community_id)},
            )
        ).mappings().all()

        if match_rows:
            game_ids = list({r["game_id"] for r in match_rows})
            lineup_stmt = text(
                """
                SELECT game_id, team_id, player_id
                FROM public.game_lineups
                WHERE game_id = ANY(:game_ids)
                """
            ).bindparams(
                bindparam("game_ids", value=game_ids, type_=PG_ARRAY(PG_UUID(as_uuid=True)))
            )
            lineup_rows = (await self.session.execute(lineup_stmt)).mappings().all()

            roster_by_game_team: dict[tuple[UUID, UUID], list[UUID]] = {}
            for lr in lineup_rows:
                roster_by_game_team.setdefault(
                    (lr["game_id"], lr["team_id"]), []
                ).append(lr["player_id"])

            outcomes: list[SetMatchOutcome] = []
            for mr in match_rows:
                gid: UUID = mr["game_id"]
                team_a = [
                    pid
                    for pid in roster_by_game_team.get((gid, mr["team_a_id"]), [])
                    if pid in players_by_id
                ]
                team_b = [
                    pid
                    for pid in roster_by_game_team.get((gid, mr["team_b_id"]), [])
                    if pid in players_by_id
                ]
                if not team_a or not team_b or (set(team_a) & set(team_b)):
                    continue

                score_a = int(mr["team_a_score"])
                score_b = int(mr["team_b_score"])
                outcomes.append(
                    SetMatchOutcome(
                        team_a_user_ids=team_a,
                        team_b_user_ids=team_b,
                        score_a=score_a,
                        score_b=score_b,
                    )
                )

                winners = team_a if score_a > score_b else team_b
                losers = team_b if score_a > score_b else team_a
                for pid in team_a + team_b:
                    games_played_map[pid] += 1
                for pid in winners:
                    wins_map[pid] += 1
                for pid in losers:
                    losses_map[pid] += 1

            if outcomes:
                replayed = self.balancer.recalculate_outcomes(
                    players_by_id, outcomes
                )
                for pid, upd in replayed.items():
                    players_by_id[pid] = RatingPlayer(
                        user_id=pid,
                        mu=float(upd.mu),
                        sigma=float(upd.sigma),
                    )

        ts_value = matched_at or utc_now()
        set_payload: dict[UUID, tuple[float, float, int]] = {
            pid: (
                float(players_by_id[pid].mu),
                float(players_by_id[pid].sigma),
                int(games_played_map[pid]),
            )
            for pid in all_player_ids
        }
        await self.ratings_repo.set_ratings(
            community_id,
            set_payload,
            matched_at=ts_value,
        )

        for pid in all_player_ids:
            rp = players_by_id[pid]
            await self.session.execute(
                text(
                    """
                    UPDATE public.players
                    SET
                        mu = :mu,
                        sigma = :sigma,
                        games_played = :games_played,
                        wins = :wins,
                        losses = :losses,
                        updated_at = timezone('utc'::text, now())
                    WHERE id = CAST(:player_id AS uuid)
                      AND community_id = CAST(:community_id AS uuid)
                    """
                ),
                {
                    "player_id": str(pid),
                    "community_id": str(community_id),
                    "mu": float(rp.mu),
                    "sigma": float(rp.sigma),
                    "games_played": int(games_played_map[pid]),
                    "wins": int(wins_map[pid]),
                    "losses": int(losses_map[pid]),
                },
            )

    async def get_game_or_404(
        self, game_id: uuid.UUID, *, for_update: bool = False
    ) -> Game:
        game = (
            await self.repo.get_by_id_for_update(game_id)
            if for_update
            else await self.repo.get_by_id(game_id)
        )
        if game is None:
            raise NotFoundError("Game not found")
        return game

    async def get_game(self, game_id: uuid.UUID, tg_user_id: int) -> GameResponse:
        game = await self.get_game_or_404(game_id)
        await self.communities_service.ensure_member(game.community_id, tg_user_id)
        return await self.to_game_response(game)

    async def list_game_signups(
        self,
        game_id: uuid.UUID,
        tg_user_id: int,
    ) -> list[SignupParticipant]:
        game = await self.get_game_or_404(game_id)
        await self.communities_service.ensure_member(game.community_id, tg_user_id)
        signups_service = SignupsService(self.session, bot=self.bot)
        return await signups_service.list_game_signups(
            game_id, tg_user_id=tg_user_id
        )

    async def to_game_response(
        self,
        game: Game,
        *,
        signups_count: int | None = None,
        preset: dict[str, Any] | None = None,
    ) -> GameResponse:
        resolved_count = (
            signups_count
            if signups_count is not None
            else await self.repo.count_signups(game.id)
        )
        resolved_preset = preset
        if resolved_preset is None:
            resolved_preset = await resolve_community_preset(
                self.session,
                game.community_id,
                game.preset_id,
                raise_if_missing=False,
            )

        data = GameResponse.model_validate(game)
        data.signups_count = resolved_count
        if resolved_preset is not None:
            if resolved_preset.get("default_player_limit") is not None:
                data.player_limit = int(resolved_preset["default_player_limit"])
            parsed_fee = _parse_optional_decimal(
                resolved_preset.get("default_entry_fee")
            )
            if parsed_fee is not None:
                data.entry_fee = parsed_fee
            data.organizer_name = str(resolved_preset.get("organizer_name") or "")
            data.payment_details = str(
                resolved_preset.get("payment_details") or ""
            )
        return data

    async def create_game(
        self, tg_user_id: int, payload: GameCreateRequest
    ) -> GameResponse:
        await self.communities_service.get_community_or_404(payload.community_id)
        await self.communities_service.ensure_manager(
            payload.community_id, tg_user_id
        )

        requested_preset_id = getattr(payload, "preset_id", None)
        preset = await resolve_community_preset(
            self.session,
            payload.community_id,
            requested_preset_id,
            raise_if_missing=requested_preset_id is not None,
        )

        game_date = getattr(payload, "game_date", None) or (
            payload.starts_at.date()
            if getattr(payload, "starts_at", None) is not None
            else utc_now().date()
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
            fallback_start=preset.get("default_start_time") if preset else None,
            fallback_end=preset.get("default_end_time") if preset else None,
        )

        venue_id = getattr(payload, "venue_id", None) or (
            preset.get("default_venue_id") if preset else None
        )
        await self._validate_venue_in_community(payload.community_id, venue_id)

        preset_id = preset["id"] if preset is not None else requested_preset_id

        game = await self.repo.create_game(
            community_id=payload.community_id,
            preset_id=preset_id,
            venue_id=venue_id,
            title=payload.title.strip(),
            game_date=game_date,
            start_time=start_time,
            end_time=end_time,
            status=GameStatus.OPEN.value,
        )
        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game, signups_count=0, preset=preset)

    async def list_community_games(
        self,
        community_id: uuid.UUID,
        tg_user_id: int,
    ) -> list[GameResponse]:
        await self.communities_service.ensure_member(community_id, tg_user_id)
        games = await self.repo.list_by_community(community_id)
        counts = await self.repo.count_signups_by_games([g.id for g in games])
        presets_by_id, default_by_community = await load_presets_by_community(
            self.session,
            [community_id],
        )
        fallback_preset = default_by_community.get(community_id)
        return [
            await self.to_game_response(
                g,
                signups_count=counts.get(g.id, 0),
                preset=(
                    presets_by_id.get(g.preset_id)
                    if g.preset_id is not None
                    else fallback_preset
                ),
            )
            for g in games
        ]

    async def update_game(
        self,
        game_id: uuid.UUID,
        tg_user_id: int,
        payload: GameUpdateRequest,
    ) -> GameResponse:
        game = await self.get_game_or_404(game_id, for_update=True)
        await self.communities_service.ensure_manager(game.community_id, tg_user_id)

        previous_status = game.status
        updates: dict[str, Any] = {}

        requested_preset_id = getattr(payload, "preset_id", None)
        if requested_preset_id is not None:
            preset = await resolve_community_preset(
                self.session,
                game.community_id,
                requested_preset_id,
                raise_if_missing=True,
            )
            updates["preset_id"] = preset["id"] if preset is not None else None
        if payload.title is not None:
            updates["title"] = payload.title.strip()
        if getattr(payload, "venue_id", None) is not None:
            await self._validate_venue_in_community(
                game.community_id, payload.venue_id
            )
            updates["venue_id"] = payload.venue_id
        if getattr(payload, "game_date", None) is not None:
            updates["game_date"] = payload.game_date

        new_start = (
            payload.start_time if payload.start_time is not None else game.start_time
        )
        new_end = payload.end_time if payload.end_time is not None else game.end_time
        if payload.start_time is not None or payload.end_time is not None:
            if new_end <= new_start:
                raise AppError(
                    "INVALID_TIME_RANGE", "end_time must be after start_time"
                )
            updates["start_time"] = new_start
            updates["end_time"] = new_end

        closing_game_day = False
        if payload.status is not None:
            next_status = (
                payload.status.value
                if isinstance(payload.status, GameStatus)
                else str(payload.status)
            )
            updates["status"] = next_status
            if next_status == GameStatus.CLOSED.value:
                closing_game_day = previous_status != GameStatus.CLOSED.value
                now_ts = utc_now()
                updates["closed_at"] = game.closed_at or now_ts
                if game.finished_at is None:
                    updates["finished_at"] = now_ts
                actor_id = await self._resolve_actor_user_id(tg_user_id)
                if actor_id is not None:
                    updates["closed_by_user_id"] = actor_id
            elif previous_status == GameStatus.CLOSED.value:
                updates["closed_at"] = None
                updates["closed_by_user_id"] = None

        if updates:
            await self.repo.update_game(game, **updates)

        editing_closed_game_day = (
            previous_status == GameStatus.CLOSED.value
            and bool(updates.keys() & _RATING_AFFECTING_UPDATE_KEYS)
        )
        if closing_game_day or editing_closed_game_day:
            await self.recalculate_community_trueskill(game.community_id)

        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game)

    async def balance_teams(
        self, game_id: uuid.UUID, tg_user_id: int
    ) -> TeamBalanceResult:
        game = await self.get_game_or_404(game_id)
        await self.communities_service.ensure_manager(game.community_id, tg_user_id)

        signups = await self.repo.list_signups(game_id)
        player_ids = list(dict.fromkeys(s.player_id for s in signups))
        if len(player_ids) < 3:
            raise AppError(
                "INVALID_STATE", "At least 3 players are required to form 3 teams"
            )

        defaults = await self.ratings_repo.ensure_defaults(
            game.community_id, player_ids
        )
        rating_players = [
            RatingPlayer(
                user_id=pid,
                mu=defaults[pid][0],
                sigma=defaults[pid][1],
            )
            for pid in player_ids
        ]
        return self.balancer.balance_three_teams(rating_players)

    async def record_set_result(
        self,
        game_id: uuid.UUID,
        tg_user_id: int,
        payload: SetResultRequest,
    ) -> GameResponse:
        game = await self.get_game_or_404(game_id, for_update=True)
        await self.communities_service.ensure_manager(game.community_id, tg_user_id)

        if game.status == GameStatus.CLOSED.value:
            raise ConflictError(
                "Game is already closed and results have been recorded"
            )

        all_uids = await self._validate_lineup_and_score(
            community_id=game.community_id,
            team_a_user_ids=payload.team_a_user_ids,
            team_b_user_ids=payload.team_b_user_ids,
            score_a=payload.score_a,
            score_b=payload.score_b,
        )

        defaults = await self.ratings_repo.ensure_defaults(
            game.community_id, all_uids
        )
        players_by_id = {
            uid: RatingPlayer(
                user_id=uid,
                mu=defaults[uid][0],
                sigma=defaults[uid][1],
            )
            for uid in all_uids
        }

        updated_raw = self.balancer.update_after_set(
            players_by_id=players_by_id,
            outcome=SetMatchOutcome(
                team_a_user_ids=payload.team_a_user_ids,
                team_b_user_ids=payload.team_b_user_ids,
                score_a=payload.score_a,
                score_b=payload.score_b,
            ),
        )

        updates_by_player_id: dict[UUID, UpdatedRating] = {
            uid: _to_updated_rating(updated)
            for uid, updated in updated_raw.items()
        }

        now_ts = utc_now()
        await self.ratings_repo.upsert_ratings(
            game.community_id,
            updates_by_player_id,
            matched_at=now_ts,
        )
        actor_id = await self._resolve_actor_user_id(tg_user_id)
        close_updates: dict[str, Any] = {
            "status": GameStatus.CLOSED.value,
            "closed_at": now_ts,
        }
        if game.finished_at is None:
            close_updates["finished_at"] = now_ts
        if actor_id is not None:
            close_updates["closed_by_user_id"] = actor_id

        await self.repo.update_game(game, **close_updates)
        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game)

    async def recalculate_game_ratings(
        self,
        game_id: uuid.UUID,
        tg_user_id: int,
        payload: GameRatingRecalculateRequest | None = None,
    ) -> GameResponse:
        game = await self.get_game_or_404(game_id, for_update=True)
        await self.communities_service.ensure_manager(game.community_id, tg_user_id)

        outcomes = payload.outcomes if payload is not None else []
        reset_before_replay = (
            bool(payload.reset_before_replay) if payload is not None else False
        )
        matched_at = (
            payload.matched_at
            if (payload is not None and payload.matched_at is not None)
            else utc_now()
        )

        participant_ids: list[UUID] = []
        for outcome in outcomes:
            await self._validate_lineup_and_score(
                community_id=game.community_id,
                team_a_user_ids=outcome.team_a_user_ids,
                team_b_user_ids=outcome.team_b_user_ids,
                score_a=outcome.score_a,
                score_b=outcome.score_b,
            )
            participant_ids.extend(outcome.team_a_user_ids)
            participant_ids.extend(outcome.team_b_user_ids)

        if not participant_ids:
            signups = await self.repo.list_signups(game_id)
            participant_ids = [s.player_id for s in signups]

        unique_pids = list(dict.fromkeys(participant_ids))
        if unique_pids and (outcomes or reset_before_replay):
            existing_rows = await self.ratings_repo.get_by_community_and_players(
                game.community_id,
                unique_pids,
            )
            defaults = await self.ratings_repo.ensure_defaults(
                game.community_id, unique_pids
            )

            players_by_id = {
                pid: (
                    RatingPlayer(user_id=pid, mu=DEFAULT_MU, sigma=DEFAULT_SIGMA)
                    if reset_before_replay
                    else RatingPlayer(
                        user_id=pid,
                        mu=defaults[pid][0],
                        sigma=defaults[pid][1],
                    )
                )
                for pid in unique_pids
            }

            replayed = self.balancer.recalculate_outcomes(players_by_id, outcomes)

            set_payload: dict[UUID, tuple[float, float, int]] = {}
            for pid in unique_pids:
                existing_row = existing_rows.get(pid)
                base_games = (
                    0
                    if reset_before_replay or existing_row is None
                    else max(0, int(existing_row.games_played or 0))
                )
                step_count = sum(
                    1
                    for o in outcomes
                    if o.score_a != o.score_b
                    and (pid in o.team_a_user_ids or pid in o.team_b_user_ids)
                )
                upd = replayed.get(pid)
                if upd is not None:
                    set_payload[pid] = (upd.mu, upd.sigma, base_games + step_count)
                elif reset_before_replay:
                    set_payload[pid] = (DEFAULT_MU, DEFAULT_SIGMA, 0)

            if set_payload:
                await self.ratings_repo.set_ratings(
                    game.community_id,
                    set_payload,
                    matched_at=matched_at,
                )

        await self.session.commit()
        await self.session.refresh(game)
        return await self.to_game_response(game)
