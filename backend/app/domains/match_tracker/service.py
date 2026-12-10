from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import BadRequestError, ConflictError, NotFoundError
from backend.app.core.time import utc_now
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.match_tracker.repository import MatchTrackerRepository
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

logger = logging.getLogger(__name__)


class MatchTrackerService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self._session = session
        self._bot = bot
        self._repo = MatchTrackerRepository(session)
        self._communities = CommunitiesService(session, bot=bot)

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

    async def get_workspace(self, tg_user_id: int, game_id: UUID) -> MatchWorkspaceResponse:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        community_id: UUID = game["community_id"]
        await self._ensure_default_teams(game_id)

        settings_obj = game.get("settings") or {}
        use_scoreboard = bool(settings_obj.get("use_scoreboard", False))
        sb_row = await self._repo.get_scoreboard_info(game_id, community_id)

        scoreboard = ScoreboardInfo(
            enabled=use_scoreboard,
            scoreboard_id=sb_row["id"] if sb_row else None,
            name=sb_row["name"] if sb_row else None,
            version=int(sb_row["version"]) if sb_row else 0,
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

    async def update_rosters(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: UpdateRostersRequest,
    ) -> list[GameTeamItem]:
        await self._get_game_and_check_access(tg_user_id, game_id)
        seen_players: set[UUID] = set()
        seen_names: set[str] = set()
        result_teams: list[GameTeamItem] = []

        try:
            async with self._session.begin_nested():
                for t_in in payload.teams:
                    clean_name = t_in.name.strip()
                    if not clean_name:
                        raise BadRequestError("Team name must not be empty")
                    if clean_name in seen_names:
                        raise BadRequestError(f"Duplicate team name '{clean_name}' in game")
                    seen_names.add(clean_name)

                    if t_in.id is not None:
                        row = await self._repo.update_game_team_name(game_id, t_in.id, clean_name)
                        if not row:
                            row = await self._repo.upsert_game_team_by_name(game_id, clean_name)
                        team_id: UUID = row["id"]
                    else:
                        row = await self._repo.upsert_game_team_by_name(game_id, clean_name)
                        team_id = row["id"]

                    await self._repo.delete_team_lineups(game_id, team_id)

                    assigned_for_team: list[UUID] = []
                    for pid in t_in.player_ids:
                        if pid in seen_players:
                            continue
                        seen_players.add(pid)
                        assigned_for_team.append(pid)
                        await self._repo.upsert_game_lineup(game_id, team_id, pid)

                    result_teams.append(
                        GameTeamItem(
                            id=team_id,
                            game_id=game_id,
                            name=clean_name,
                            player_ids=assigned_for_team,
                        )
                    )

            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            logger.warning(
                "IntegrityError updating rosters for game_id=%s by tg_user_id=%s",
                game_id,
                tg_user_id,
                exc_info=True,
            )
            raise ConflictError("Team name or lineup assignment conflicts with game rules") from exc

        return result_teams

    async def upsert_match_result(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: UpsertMatchResultRequest,
    ) -> GameMatchItem:
        await self._get_game_and_check_access(tg_user_id, game_id)
        if payload.team_a_id == payload.team_b_id:
            raise BadRequestError("Teams must be different")

        finished_at = utc_now() if payload.match_status == "finished" else None

        try:
            async with self._session.begin_nested():
                if payload.match_id is not None:
                    row = await self._repo.update_game_match(
                        game_id=game_id,
                        match_id=payload.match_id,
                        team_a_id=payload.team_a_id,
                        team_b_id=payload.team_b_id,
                        match_order=payload.match_order,
                        team_a_score=payload.team_a_score,
                        team_b_score=payload.team_b_score,
                        match_status=payload.match_status,
                        finished_at=finished_at,
                    )
                    if not row:
                        raise NotFoundError("Match not found")
                else:
                    row = await self._repo.insert_game_match(
                        game_id=game_id,
                        team_a_id=payload.team_a_id,
                        team_b_id=payload.team_b_id,
                        match_order=payload.match_order,
                        team_a_score=payload.team_a_score,
                        team_b_score=payload.team_b_score,
                        match_status=payload.match_status,
                        finished_at=finished_at,
                    )

            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            logger.warning(
                "IntegrityError upserting match result for game_id=%s by tg_user_id=%s",
                game_id,
                tg_user_id,
                exc_info=True,
            )
            raise ConflictError("Invalid match reference or conflicting match state") from exc

        return GameMatchItem(**row)

    async def create_substitution(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: CreateSubstitutionRequest,
    ) -> SubstitutionItem:
        await self._get_game_and_check_access(tg_user_id, game_id)
        if payload.outgoing_player_id == payload.incoming_player_id:
            raise BadRequestError("Outgoing and incoming players must differ")

        credit_id = payload.credit_player_id or payload.outgoing_player_id
        if credit_id not in (payload.outgoing_player_id, payload.incoming_player_id):
            raise BadRequestError("credit_player_id must match outgoing or incoming player")

        try:
            async with self._session.begin_nested():
                match_id = payload.match_id
                if match_id is None:
                    match_id = await self._get_or_create_live_match_id(
                        game_id=game_id,
                        match_order=payload.match_order,
                        active_team_id=payload.team_id,
                    )

                row = await self._repo.insert_substitution(
                    game_id=game_id,
                    match_id=match_id,
                    team_id=payload.team_id,
                    outgoing_player_id=payload.outgoing_player_id,
                    incoming_player_id=payload.incoming_player_id,
                    played_full_set=payload.played_full_set,
                    credit_player_id=credit_id,
                )

            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            logger.warning(
                "IntegrityError creating substitution for game_id=%s by tg_user_id=%s",
                game_id,
                tg_user_id,
                exc_info=True,
            )
            raise BadRequestError("Invalid match, team, or player reference for substitution") from exc

        return SubstitutionItem(**row)

    async def record_action(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: RecordActionRequest,
    ) -> ActionLogItem:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        community_id: UUID = game["community_id"]

        action_row = await self._repo.get_community_action(payload.action_id, community_id)
        if not action_row:
            raise NotFoundError("Action not found in game community")

        try:
            async with self._session.begin_nested():
                if payload.match_id is not None and payload.increment_score_team_id is not None:
                    await self._repo.increment_match_score_for_team(
                        game_id=game_id,
                        match_id=payload.match_id,
                        team_id=payload.increment_score_team_id,
                    )

                log_row = await self._repo.insert_action_log(
                    game_id=game_id,
                    match_id=payload.match_id,
                    action_id=payload.action_id,
                    player_id=payload.player_id,
                    details=payload.details,
                )

            player_name: str | None = None
            if payload.player_id is not None:
                player_name = await self._repo.get_player_name(payload.player_id)

            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            logger.warning(
                "IntegrityError recording action for game_id=%s by tg_user_id=%s",
                game_id,
                tg_user_id,
                exc_info=True,
            )
            raise BadRequestError("Invalid match or player reference for action log") from exc

        return ActionLogItem(
            id=log_row["id"],
            game_id=log_row["game_id"],
            match_id=log_row["match_id"],
            action_id=log_row["action_id"],
            action_title=action_row["title"],
            points=float(action_row["points"]),
            player_id=log_row["player_id"],
            player_name=player_name,
            details=dict(log_row["details"] or {}),
            created_at=log_row["created_at"],
        )

    async def undo_last_match_action(
        self,
        tg_user_id: int,
        game_id: UUID,
        match_id: UUID | None = None,
    ) -> ActionLogItem:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        community_id: UUID = game["community_id"]

        try:
            async with self._session.begin_nested():
                deleted_row = await self._repo.delete_latest_action_log_for_match(game_id, match_id)
                if not deleted_row:
                    raise NotFoundError("No action log entry to undo")

            action_row = await self._repo.get_community_action(deleted_row["action_id"], community_id)
            player_name: str | None = None
            if deleted_row["player_id"] is not None:
                player_name = await self._repo.get_player_name(deleted_row["player_id"])

            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            logger.warning(
                "IntegrityError undoing last action for game_id=%s by tg_user_id=%s",
                game_id,
                tg_user_id,
                exc_info=True,
            )
            raise ConflictError("Could not undo action due to conflicting state") from exc

        return ActionLogItem(
            id=deleted_row["id"],
            game_id=deleted_row["game_id"],
            match_id=deleted_row["match_id"],
            action_id=deleted_row["action_id"],
            action_title=action_row["title"] if action_row else "",
            points=float(action_row["points"]) if action_row else 0.0,
            player_id=deleted_row["player_id"],
            player_name=player_name,
            details=dict(deleted_row["details"] or {}),
            created_at=deleted_row["created_at"],
        )

    async def undo_action(
        self,
        tg_user_id: int,
        game_id: UUID,
        action_log_id: UUID,
    ) -> None:
        await self._get_game_and_check_access(tg_user_id, game_id)

        try:
            async with self._session.begin_nested():
                deleted = await self._repo.delete_action_log(game_id, action_log_id)
                if not deleted:
                    raise NotFoundError("Action log entry not found")
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            logger.warning(
                "IntegrityError deleting action_log_id=%s in game_id=%s",
                action_log_id,
                game_id,
                exc_info=True,
            )
            raise ConflictError("Could not delete action log entry") from exc
