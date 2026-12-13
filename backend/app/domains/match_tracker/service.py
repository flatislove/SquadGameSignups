from __future__ import annotations

from itertools import combinations
import json
import logging
import random
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import BadRequestError, ConflictError, NotFoundError
from backend.app.core.time import utc_now
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.match_tracker.live_table_publisher import deliver_live_table_message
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
from backend.app.domains.trueskill.schemas import RatingPlayer, SetMatchOutcome
from backend.app.domains.trueskill.service import (
    DEFAULT_MU,
    DEFAULT_SIGMA,
    TrueSkillBalancer,
)

logger = logging.getLogger(__name__)


def _normalize_details(raw_details: Any) -> dict[str, Any]:
    if isinstance(raw_details, dict):
        return dict(raw_details)
    if isinstance(raw_details, str) and raw_details.strip():
        try:
            parsed = json.loads(raw_details)
            return dict(parsed) if isinstance(parsed, dict) else {}
        except (TypeError, ValueError):
            return {}
    return {}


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
        """Полный хронологический пересчёт TrueSkill по всем игрокам сообщества
        (вызывается при закрытии или редактировании игрового дня).
        """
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
            players_by_id[pid] = RatingPlayer(
                user_id=pid,
                mu=DEFAULT_MU,
                sigma=DEFAULT_SIGMA,
            )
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
                roster_by_game_team.setdefault((lr["game_id"], lr["team_id"]), []).append(
                    lr["player_id"]
                )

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
                    players_by_id[pid] = RatingPlayer(
                        user_id=pid,
                        mu=upd.mu,
                        sigma=upd.sigma,
                    )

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
            details=_normalize_details(log_row.get("details")),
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
            details=_normalize_details(deleted_row.get("details")),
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

    async def balance_lineups(
        self,
        game_id: UUID,
        tg_user_id: int,
        *,
        team_count: int = 3,
        max_variants: int = 5,
    ) -> dict[str, Any]:
        """Generate up to max_variants (default 5) balanced lineups using TrueSkill."""
        await self._get_game_and_check_access(tg_user_id, game_id)
        num_teams = max(2, int(team_count))
        limit_variants = max(1, min(5, int(max_variants)))

        signups_rows = await self._repo.list_game_signups(game_id)
        if len(signups_rows) < num_teams:
            return {"variants": [], "message": "Недостаточно игроков для балансировки"}

        entries: list[tuple[str, float, float]] = []
        for idx, row in enumerate(signups_rows):
            pid_raw = row.get("player_id") or row.get("user_id") or row.get("id") or idx
            mu_val = float(row.get("mu", 25.0) or 25.0)
            sigma_val = float(row.get("sigma", 8.333) or 8.333)
            entries.append((str(pid_raw), mu_val, sigma_val))

        sorted_entries = sorted(entries, key=lambda item: item[1] - 3.0 * item[2], reverse=True)
        variants: list[dict[str, Any]] = []
        seen_splits: set[tuple[tuple[str, ...], ...]] = set()

        for attempt in range(limit_variants * 4):
            if len(variants) >= limit_variants:
                break

            shuffled = sorted_entries.copy()
            if attempt > 0:
                random.shuffle(shuffled)

            n = len(shuffled)
            base_sizes = [n // num_teams + (1 if i < n % num_teams else 0) for i in range(num_teams)]

            if num_teams == 3 and n <= 12:
                indices = list(range(n))
                best_split: tuple[list[tuple[str, float, float]], ...] | None = None
                best_score: tuple[float, float] | None = None

                for c0 in combinations(indices, base_sizes[0]):
                    s0 = set(c0)
                    rem1 = [i for i in indices if i not in s0]
                    for c1 in combinations(rem1, base_sizes[1]):
                        s1 = set(c1)
                        c2 = [i for i in rem1 if i not in s1]

                        t0 = [shuffled[i] for i in c0]
                        t1 = [shuffled[i] for i in c1]
                        t2 = [shuffled[i] for i in c2]

                        str0 = sum(p[1] for p in t0) / len(t0) if t0 else 0.0
                        str1 = sum(p[1] for p in t1) / len(t1) if t1 else 0.0
                        str2 = sum(p[1] for p in t2) / len(t2) if t2 else 0.0

                        spread = max(str0, str1, str2) - min(str0, str1, str2)
                        sigma_imb = (
                            abs(sum(p[2] for p in t0) - sum(p[2] for p in t1))
                            + abs(sum(p[2] for p in t1) - sum(p[2] for p in t2))
                        )
                        score = (spread, sigma_imb)
                        if best_score is None or score < best_score:
                            best_score = score
                            best_split = (t0, t1, t2)

                buckets = list(best_split) if best_split is not None else [[] for _ in range(num_teams)]
            else:
                buckets = [[] for _ in range(num_teams)]
                for idx, item in enumerate(shuffled):
                    cycle = idx // num_teams
                    pos = idx % num_teams
                    bucket_idx = pos if cycle % 2 == 0 else (num_teams - 1 - pos)
                    buckets[bucket_idx].append(item)

            team_ids = [[item[0] for item in group] for group in buckets]
            split_key = tuple(tuple(sorted(group)) for group in team_ids)
            if split_key in seen_splits:
                continue
            seen_splits.add(split_key)

            ratings = [
                round(sum(item[1] for item in group) / len(group), 4) if group else 0.0
                for group in buckets
            ]
            spread = round(max(ratings) - min(ratings), 4) if ratings else 0.0

            variants.append(
                {
                    "teams": team_ids,
                    "team_ratings": ratings,
                    "rating_spread": spread,
                }
            )

        return {
            "variants": variants,
            "message": f"Сгенерировано {len(variants)} вариантов баланса",
        }
