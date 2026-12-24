from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import BadRequestError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.match_tracker.actions_service import (
    create_substitution as _create_substitution,
    record_action as _record_action,
    undo_action as _undo_action,
    undo_last_match_action as _undo_last_match_action,
    upsert_match_result as _upsert_match_result,
)
from backend.app.domains.match_tracker.live_table_publisher import deliver_live_table_message
from backend.app.domains.match_tracker.repository import MatchTrackerRepository
from backend.app.domains.match_tracker.rosters_service import (
    balance_lineups as _balance_lineups,
    update_rosters as _update_rosters,
)
from backend.app.domains.match_tracker.schemas import (
    ActionLogItem,
    CommunityActionItem,
    CreateSubstitutionRequest,
    GameMatchItem,
    GameSummaryItem,
    GameTeamItem,
    MatchWorkspaceResponse,
    RecordActionRequest,
    ScoreboardInfo,
    SignedUpPlayerItem,
    SubstitutionItem,
    UpdateRostersRequest,
    UpsertMatchResultRequest,
)
from backend.app.domains.scoreboard import ScoreboardService
from backend.app.domains.trueskill.schemas import RatingPlayer, SetMatchOutcome
from backend.app.domains.trueskill.service import DEFAULT_MU, DEFAULT_SIGMA, TrueSkillBalancer

logger = logging.getLogger(__name__)


class MatchTrackerService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self._session = session
        self._bot = bot
        self._repo = MatchTrackerRepository(session)
        self._communities = CommunitiesService(session, bot=bot)
        self._balancer = TrueSkillBalancer()

    async def list_community_games(
        self,
        tg_user_id: int,
        community_id: UUID,
    ) -> list[GameSummaryItem]:
        await self._communities.get_accessible_community_or_404(community_id, tg_user_id)
        rows = await self._repo.list_community_games(community_id)
        return [GameSummaryItem(**r) for r in rows]

    async def _get_game_and_check_access(self, tg_user_id: int, game_id: UUID) -> dict[str, Any]:
        game = await self._repo.get_game_with_community_settings(game_id)
        if not game:
            raise NotFoundError("Game not found")

        await self._communities.get_accessible_community_or_404(
            game["community_id"],
            tg_user_id,
        )
        return game

    async def _ensure_default_teams(self, game_id: UUID) -> None:
        if await self._repo.has_game_teams(game_id):
            return

        for name in ("K1", "K2", "K3"):
            await self._repo.insert_game_team_if_absent(game_id, name)

    async def _get_or_create_live_match_id(
        self,
        game_id: UUID,
        match_order: int,
        active_team_id: UUID,
    ) -> UUID:
        existing_id = await self._repo.find_open_match_id(game_id, match_order)
        if existing_id:
            return existing_id

        team_rows = await self._repo.list_game_teams(game_id)
        team_ids = [r["id"] for r in team_rows]
        if active_team_id not in team_ids:
            raise BadRequestError("Team does not belong to this game")

        team_b_id = next((tid for tid in team_ids if tid != active_team_id), None)
        if team_b_id is None:
            raise BadRequestError("At least two teams are required in the game to create a match")

        return await self._repo.create_live_match(
            game_id=game_id,
            team_a_id=active_team_id,
            team_b_id=team_b_id,
            match_order=match_order,
        )

    async def recalculate_community_trueskill(self, community_id: UUID) -> None:
        """Полный хронологический пересчёт TrueSkill по всем игрокам сообщества."""
        player_rows = (
            await self._session.execute(
                text(
                    """
                    SELECT id, mu, sigma
                    FROM public.players
                    WHERE community_id = :community_id
                    ORDER BY created_at ASC, id ASC
                    """
                ),
                {"community_id": community_id},
            )
        ).mappings().all()

        if not player_rows:
            return

        players_by_id: dict[UUID, RatingPlayer] = {}
        games_played_map: dict[UUID, int] = {}
        wins_map: dict[UUID, int] = {}
        losses_map: dict[UUID, int] = {}

        for row in player_rows:
            pid: UUID = row["id"]
            players_by_id[pid] = RatingPlayer(user_id=pid, mu=DEFAULT_MU, sigma=DEFAULT_SIGMA)
            games_played_map[pid] = 0
            wins_map[pid] = 0
            losses_map[pid] = 0

        match_rows = (
            await self._session.execute(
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
                    WHERE g.community_id = :community_id
                      AND gm.status = 'finished'
                      AND gm.team_a_score <> gm.team_b_score
                    ORDER BY
                        g.game_date ASC NULLS LAST,
                        g.start_time ASC NULLS LAST,
                        g.created_at ASC,
                        gm.match_order ASC,
                        gm.created_at ASC
                    """
                ),
                {"community_id": community_id},
            )
        ).mappings().all()

        if match_rows:
            game_ids = list({r["game_id"] for r in match_rows})
            lineup_rows = (
                await self._session.execute(
                    text(
                        """
                        SELECT game_id, team_id, player_id
                        FROM public.game_lineups
                        WHERE game_id = ANY(:game_ids)
                        """
                    ),
                    {"game_ids": game_ids},
                )
            ).mappings().all()

            roster_by_game_team: dict[tuple[UUID, UUID], list[UUID]] = {}
            for lr in lineup_rows:
                roster_by_game_team.setdefault((lr["game_id"], lr["team_id"]), []).append(lr["player_id"])

            outcomes: list[SetMatchOutcome] = []
            for mr in match_rows:
                gid: UUID = mr["game_id"]
                team_a = roster_by_game_team.get((gid, mr["team_a_id"]), [])
                team_b = roster_by_game_team.get((gid, mr["team_b_id"]), [])
                if not team_a or not team_b:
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
                    if pid in games_played_map:
                        games_played_map[pid] += 1
                for pid in winners:
                    if pid in wins_map:
                        wins_map[pid] += 1
                for pid in losers:
                    if pid in losses_map:
                        losses_map[pid] += 1

            if outcomes:
                updated_map = self._balancer.recalculate_outcomes(players_by_id, outcomes)
                for pid, upd in updated_map.items():
                    players_by_id[pid] = RatingPlayer(user_id=pid, mu=upd.mu, sigma=upd.sigma)

        for pid, rp in players_by_id.items():
            await self._session.execute(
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
                    WHERE id = :player_id AND community_id = :community_id
                    """
                ),
                {
                    "player_id": pid,
                    "community_id": community_id,
                    "mu": float(rp.mu),
                    "sigma": float(rp.sigma),
                    "games_played": int(games_played_map.get(pid, 0)),
                    "wins": int(wins_map.get(pid, 0)),
                    "losses": int(losses_map.get(pid, 0)),
                },
            )

    async def get_workspace(self, tg_user_id: int, game_id: UUID) -> MatchWorkspaceResponse:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        community_id: UUID = game["community_id"]
        await self._ensure_default_teams(game_id)

        settings_obj = game.get("settings") or {}
        use_scoreboard = bool(settings_obj.get("use_scoreboard", False))
        sb_row = await self._repo.get_scoreboard_info(game_id, community_id)

        sb_name = sb_row["name"] if sb_row else None
        sb_service = ScoreboardService(session=self._session)
        web_app_url = sb_service.web_app_url(sb_name) if sb_name else None

        scoreboard = ScoreboardInfo(
            enabled=use_scoreboard,
            scoreboard_id=sb_row["id"] if sb_row else None,
            name=sb_name,
            version=int(sb_row["version"]) if sb_row else 0,
            status=sb_row.get("status") if sb_row else None,
            web_app_url=web_app_url,
            last_seen_at=sb_row.get("last_seen_at") if sb_row else None,
        )

        signups_rows = await self._repo.list_game_signups(game_id)
        actions_rows = await self._repo.list_community_actions(community_id)
        teams_rows = await self._repo.list_game_teams(game_id)
        lineup_rows = await self._repo.list_game_lineups(game_id)

        players_by_team: dict[UUID, list[UUID]] = {t["id"]: [] for t in teams_rows}
        for lr in lineup_rows:
            players_by_team.setdefault(lr["team_id"], []).append(lr["player_id"])

        teams = [
            GameTeamItem(
                id=t["id"],
                game_id=t["game_id"],
                name=t["name"],
                player_ids=players_by_team.get(t["id"], []),
            )
            for t in teams_rows
        ]

        matches_rows = await self._repo.list_game_matches(game_id)
        subs_rows = await self._repo.list_game_substitutions(game_id)
        logs_rows = await self._repo.list_game_action_logs(game_id, limit=100)

        return MatchWorkspaceResponse(
            game_id=game["id"],
            community_id=community_id,
            title=game["title"],
            game_date=game["game_date"],
            start_time=game["start_time"],
            end_time=game["end_time"],
            status=game["status"],
            scoreboard=scoreboard,
            signups=[SignedUpPlayerItem(**r) for r in signups_rows],
            actions=[CommunityActionItem(**r) for r in actions_rows],
            teams=teams,
            matches=[GameMatchItem(**r) for r in matches_rows],
            substitutions=[SubstitutionItem(**r) for r in subs_rows],
            action_logs=[ActionLogItem(**r) for r in logs_rows],
        )

    async def publish_or_update_live_table(
        self,
        *,
        game_id: UUID,
        tg_user_id: int,
        chat_id: Any | None = None,
    ) -> dict[str, Any]:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        community = await self._communities.get_accessible_community_or_404(
            game["community_id"],
            tg_user_id,
        )

        target_game = dict(game)
        if chat_id is not None and str(chat_id).strip():
            target_game["target_chat_id"] = chat_id

        teams_rows = await self._repo.list_game_teams(game_id)
        matches_rows = await self._repo.list_game_matches(game_id)

        players_by_team: dict[str, list[str]] = {str(t["id"]): [] for t in teams_rows}
        try:
            signups_rows = await self._repo.list_game_signups(game_id)
            lineup_rows = await self._repo.list_game_lineups(game_id)
            player_names: dict[str, str] = {
                str(s.get("player_id") or s.get("id")): str(s.get("name") or "Игрок")
                for s in signups_rows
            }
            for lr in lineup_rows:
                tid = str(lr.get("team_id") or "")
                pid = str(lr.get("player_id") or "")
                if tid in players_by_team and pid in player_names:
                    players_by_team[tid].append(player_names[pid])
        except Exception:
            logger.debug("Could not build player names per team for live table", exc_info=True)

        action_logs: list[dict[str, Any]] = []
        try:
            action_logs = await self._repo.list_game_action_logs(game_id, limit=500)
        except Exception:
            logger.debug("Could not load action logs for live table", exc_info=True)

        delivery = await deliver_live_table_message(
            bot=self._bot,
            game_id=game_id,
            game=target_game,
            community=community,
            teams_rows=teams_rows,
            matches_rows=matches_rows,
            players_by_team=players_by_team,
            action_logs=action_logs,
        )

        live_table_meta = delivery.pop("live_table_meta", None)
        if delivery.get("delivered") and isinstance(live_table_meta, dict):
            update_meta_fn = getattr(self._repo, "update_game_live_table_meta", None)
            if callable(update_meta_fn):
                try:
                    async with self._session.begin_nested():
                        await update_meta_fn(game_id, live_table_meta)
                    await self._session.commit()
                except Exception:
                    await self._session.rollback()
                    logger.warning(
                        "Failed to persist live_table metadata for game_id=%s",
                        game_id,
                        exc_info=True,
                    )

        return delivery

    async def update_rosters(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: UpdateRostersRequest,
    ) -> list[GameTeamItem]:
        await self._get_game_and_check_access(tg_user_id, game_id)
        return await _update_rosters(self._session, self._repo, tg_user_id, game_id, payload)

    async def upsert_match_result(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: UpsertMatchResultRequest,
    ) -> GameMatchItem:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        return await _upsert_match_result(
            self._session,
            self._repo,
            tg_user_id=tg_user_id,
            game_id=game_id,
            community_id=game["community_id"],
            payload=payload,
        )

    async def create_substitution(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: CreateSubstitutionRequest,
    ) -> SubstitutionItem:
        await self._get_game_and_check_access(tg_user_id, game_id)
        return await _create_substitution(
            self._session,
            self._repo,
            tg_user_id=tg_user_id,
            game_id=game_id,
            payload=payload,
            resolve_live_match_id=self._get_or_create_live_match_id,
        )

    async def record_action(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: RecordActionRequest,
    ) -> ActionLogItem:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        return await _record_action(
            self._session,
            self._repo,
            tg_user_id=tg_user_id,
            game_id=game_id,
            community_id=game["community_id"],
            payload=payload,
        )

    async def undo_last_match_action(
        self,
        tg_user_id: int,
        game_id: UUID,
        match_id: UUID | None = None,
    ) -> ActionLogItem:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        return await _undo_last_match_action(
            self._session,
            self._repo,
            tg_user_id=tg_user_id,
            game_id=game_id,
            community_id=game["community_id"],
            match_id=match_id,
        )

    async def undo_action(
        self,
        tg_user_id: int,
        game_id: UUID,
        action_log_id: UUID,
    ) -> None:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        await _undo_action(
            self._session,
            self._repo,
            game_id=game_id,
            action_log_id=action_log_id,
            community_id=game["community_id"],
        )

    async def balance_lineups(
        self,
        game_id: UUID,
        tg_user_id: int,
        *,
        team_count: int = 3,
        max_variants: int = 5,
    ) -> dict[str, Any]:
        await self._get_game_and_check_access(tg_user_id, game_id)
        return await _balance_lineups(
            self._repo,
            game_id,
            team_count=team_count,
            max_variants=max_variants,
        )
