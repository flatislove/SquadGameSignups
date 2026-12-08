from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import NotFoundError
from backend.app.domains.communities.service import CommunitiesService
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


def _bad_request(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=detail,
    )


class MatchTrackerService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._communities = CommunitiesService(session)

    async def list_community_games(
        self,
        tg_user_id: int,
        community_id: UUID,
    ) -> list[GameSummaryItem]:
        await self._communities.get_accessible_community_or_404(community_id, tg_user_id)

        rows = (
            await self._session.execute(
                text(
                    """
                    SELECT
                        g.id,
                        g.community_id,
                        g.title,
                        g.game_date,
                        g.start_time,
                        g.end_time,
                        g.player_limit,
                        g.status::text AS status,
                        COUNT(*) FILTER (WHERE gs.signup_status = 'confirmed')::int AS confirmed_count,
                        COUNT(*) FILTER (WHERE gs.signup_status = 'reserve')::int AS reserve_count,
                        a.status::text AS announcement_status
                    FROM public.games g
                    LEFT JOIN public.game_signups gs
                        ON gs.game_id = g.id AND gs.community_id = g.community_id
                    LEFT JOIN public.announcements a
                        ON a.game_id = g.id
                    WHERE g.community_id = :community_id
                      AND g.status IN ('scheduled', 'open', 'live', 'closed')
                    GROUP BY g.id, a.status
                    ORDER BY g.game_date DESC, g.start_time DESC, g.created_at DESC
                    """
                ),
                {"community_id": str(community_id)},
            )
        ).mappings().all()

        return [GameSummaryItem(**dict(r)) for r in rows]

    async def _get_game_and_check_access(self, tg_user_id: int, game_id: UUID) -> dict[str, Any]:
        game_row = (
            await self._session.execute(
                text(
                    """
                    SELECT
                        g.id,
                        g.community_id,
                        g.title,
                        g.game_date,
                        g.start_time,
                        g.end_time,
                        g.status::text AS status,
                        c.settings
                    FROM public.games g
                    JOIN public.communities c ON c.id = g.community_id
                    WHERE g.id = :game_id
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().first()

        if not game_row:
            raise NotFoundError("Game not found")

        await self._communities.get_accessible_community_or_404(
            game_row["community_id"],
            tg_user_id,
        )
        return dict(game_row)

    async def _ensure_default_teams(self, game_id: UUID) -> None:
        existing = (
            await self._session.execute(
                text("SELECT id FROM public.game_teams WHERE game_id = :game_id LIMIT 1"),
                {"game_id": str(game_id)},
            )
        ).first()
        if existing:
            return

        for name in ("K1", "K2", "K3"):
            await self._session.execute(
                text(
                    """
                    INSERT INTO public.game_teams (game_id, name)
                    VALUES (:game_id, :name)
                    ON CONFLICT (game_id, name) DO NOTHING
                    """
                ),
                {"game_id": str(game_id), "name": name},
            )

    async def get_workspace(self, tg_user_id: int, game_id: UUID) -> MatchWorkspaceResponse:
        game = await self._get_game_and_check_access(tg_user_id, game_id)
        community_id: UUID = game["community_id"]
        await self._ensure_default_teams(game_id)

        settings_obj = game.get("settings") or {}
        use_scoreboard = bool(settings_obj.get("use_scoreboard", False))

        sb_row = (
            await self._session.execute(
                text(
                    """
                    SELECT id, name, version
                    FROM public.scoreboards
                    WHERE active_game_id = :game_id
                       OR community_id = :community_id
                    ORDER BY (active_game_id = :game_id) DESC, updated_at DESC
                    LIMIT 1
                    """
                ),
                {"game_id": str(game_id), "community_id": str(community_id)},
            )
        ).mappings().first()

        scoreboard = ScoreboardInfo(
            enabled=use_scoreboard,
            scoreboard_id=sb_row["id"] if sb_row else None,
            name=sb_row["name"] if sb_row else None,
            version=int(sb_row["version"]) if sb_row else 0,
        )

        signups_rows = (
            await self._session.execute(
                text(
                    """
                    SELECT
                        gs.id AS signup_id,
                        p.id AS player_id,
                        p.name,
                        p.telegram_username,
                        p.gender,
                        gs.signup_status::text AS signup_status,
                        gs.payment_status::text AS payment_status
                    FROM public.game_signups gs
                    JOIN public.players p ON p.id = gs.player_id
                    WHERE gs.game_id = :game_id
                      AND gs.signup_status <> 'cancelled'
                    ORDER BY
                        CASE gs.signup_status WHEN 'confirmed' THEN 0 ELSE 1 END,
                        gs.created_at ASC
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().all()

        actions_rows = (
            await self._session.execute(
                text(
                    """
                    SELECT id, community_id, title, points
                    FROM public.community_actions
                    WHERE community_id = :community_id
                    ORDER BY created_at ASC, title ASC
                    """
                ),
                {"community_id": str(community_id)},
            )
        ).mappings().all()

        teams_rows = (
            await self._session.execute(
                text(
                    """
                    SELECT id, game_id, name
                    FROM public.game_teams
                    WHERE game_id = :game_id
                    ORDER BY created_at ASC, name ASC
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().all()

        lineup_rows = (
            await self._session.execute(
                text(
                    """
                    SELECT team_id, player_id
                    FROM public.game_lineups
                    WHERE game_id = :game_id
                    ORDER BY created_at ASC
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().all()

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

        matches_rows = (
            await self._session.execute(
                text(
                    """
                    SELECT
                        id,
                        game_id,
                        team_a_id,
                        team_b_id,
                        match_order,
                        set_number,
                        team_a_score,
                        team_b_score,
                        match_status::text AS match_status,
                        finished_at
                    FROM public.game_matches
                    WHERE game_id = :game_id
                    ORDER BY match_order ASC, set_number ASC, created_at ASC
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().all()

        subs_rows = (
            await self._session.execute(
                text(
                    """
                    SELECT
                        id,
                        game_id,
                        match_id,
                        team_id,
                        set_number,
                        outgoing_player_id,
                        incoming_player_id,
                        played_full_set,
                        credit_player_id,
                        created_at
                    FROM public.match_substitutions
                    WHERE game_id = :game_id
                    ORDER BY created_at DESC
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().all()

        logs_rows = (
            await self._session.execute(
                text(
                    """
                    SELECT
                        l.id,
                        l.game_id,
                        l.match_id,
                        l.action_id,
                        ca.title AS action_title,
                        ca.points,
                        l.player_id,
                        p.name AS player_name,
                        l.details,
                        l.created_at
                    FROM public.game_action_logs l
                    JOIN public.community_actions ca ON ca.id = l.action_id
                    LEFT JOIN public.players p ON p.id = l.player_id
                    WHERE l.game_id = :game_id
                    ORDER BY l.created_at DESC
                    LIMIT 100
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().all()

        return MatchWorkspaceResponse(
            game_id=game["id"],
            community_id=community_id,
            title=game["title"],
            game_date=game["game_date"],
            start_time=game["start_time"],
            end_time=game["end_time"],
            status=game["status"],
            scoreboard=scoreboard,
            signups=[SignedUpPlayerItem(**dict(r)) for r in signups_rows],
            actions=[CommunityActionItem(**dict(r)) for r in actions_rows],
            teams=teams,
            matches=[GameMatchItem(**dict(r)) for r in matches_rows],
            substitutions=[SubstitutionItem(**dict(r)) for r in subs_rows],
            action_logs=[ActionLogItem(**dict(r)) for r in logs_rows],
        )

    async def update_rosters(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: UpdateRostersRequest,
    ) -> list[GameTeamItem]:
        await self._get_game_and_check_access(tg_user_id, game_id)
        seen_players: set[UUID] = set()
        result_teams: list[GameTeamItem] = []

        for t_in in payload.teams:
            clean_name = t_in.name.strip()
            if not clean_name:
                raise _bad_request("Team name must not be empty")

            if t_in.id is not None:
                row = (
                    await self._session.execute(
                        text(
                            """
                            UPDATE public.game_teams
                            SET name = :name
                            WHERE id = :team_id AND game_id = :game_id
                            RETURNING id, game_id, name
                            """
                        ),
                        {
                            "team_id": str(t_in.id),
                            "game_id": str(game_id),
                            "name": clean_name,
                        },
                    )
                ).mappings().first()
                if not row:
                    raise NotFoundError("Team not found in game")
                team_id: UUID = row["id"]
            else:
                row = (
                    await self._session.execute(
                        text(
                            """
                            INSERT INTO public.game_teams (game_id, name)
                            VALUES (:game_id, :name)
                            ON CONFLICT (game_id, name) DO UPDATE SET name = EXCLUDED.name
                            RETURNING id, game_id, name
                            """
                        ),
                        {"game_id": str(game_id), "name": clean_name},
                    )
                ).mappings().first()
                team_id = row["id"]

            await self._session.execute(
                text("DELETE FROM public.game_lineups WHERE game_id = :game_id AND team_id = :team_id"),
                {"game_id": str(game_id), "team_id": str(team_id)},
            )

            assigned_for_team: list[UUID] = []
            for pid in t_in.player_ids:
                if pid in seen_players:
                    continue
                seen_players.add(pid)
                assigned_for_team.append(pid)
                await self._session.execute(
                    text(
                        """
                        INSERT INTO public.game_lineups (game_id, team_id, player_id)
                        VALUES (:game_id, :team_id, :player_id)
                        ON CONFLICT (game_id, player_id)
                        DO UPDATE SET team_id = EXCLUDED.team_id
                        """
                    ),
                    {
                        "game_id": str(game_id),
                        "team_id": str(team_id),
                        "player_id": str(pid),
                    },
                )

            result_teams.append(
                GameTeamItem(
                    id=team_id,
                    game_id=game_id,
                    name=clean_name,
                    player_ids=assigned_for_team,
                )
            )

        await self._session.commit()
        return result_teams

    async def upsert_match_result(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: UpsertMatchResultRequest,
    ) -> GameMatchItem:
        await self._get_game_and_check_access(tg_user_id, game_id)
        if payload.team_a_id == payload.team_b_id:
            raise _bad_request("Teams must be different")

        finished_at = (
            datetime.now(timezone.utc) if payload.match_status == "finished" else None
        )

        if payload.match_id is not None:
            row = (
                await self._session.execute(
                    text(
                        """
                        UPDATE public.game_matches
                        SET
                            team_a_id = :team_a_id,
                            team_b_id = :team_b_id,
                            match_order = :match_order,
                            set_number = :set_number,
                            team_a_score = :team_a_score,
                            team_b_score = :team_b_score,
                            match_status = CAST(:match_status AS public.match_status),
                            finished_at = :finished_at
                        WHERE id = :match_id AND game_id = :game_id
                        RETURNING
                            id, game_id, team_a_id, team_b_id, match_order, set_number,
                            team_a_score, team_b_score, match_status::text AS match_status, finished_at
                        """
                    ),
                    {
                        "match_id": str(payload.match_id),
                        "game_id": str(game_id),
                        "team_a_id": str(payload.team_a_id),
                        "team_b_id": str(payload.team_b_id),
                        "match_order": payload.match_order,
                        "set_number": payload.set_number,
                        "team_a_score": payload.team_a_score,
                        "team_b_score": payload.team_b_score,
                        "match_status": payload.match_status,
                        "finished_at": finished_at,
                    },
                )
            ).mappings().first()
            if not row:
                raise NotFoundError("Match not found")
        else:
            row = (
                await self._session.execute(
                    text(
                        """
                        INSERT INTO public.game_matches (
                            game_id, team_a_id, team_b_id, match_order, set_number,
                            team_a_score, team_b_score, match_status, finished_at
                        )
                        VALUES (
                            :game_id, :team_a_id, :team_b_id, :match_order, :set_number,
                            :team_a_score, :team_b_score, CAST(:match_status AS public.match_status), :finished_at
                        )
                        RETURNING
                            id, game_id, team_a_id, team_b_id, match_order, set_number,
                            team_a_score, team_b_score, match_status::text AS match_status, finished_at
                        """
                    ),
                    {
                        "game_id": str(game_id),
                        "team_a_id": str(payload.team_a_id),
                        "team_b_id": str(payload.team_b_id),
                        "match_order": payload.match_order,
                        "set_number": payload.set_number,
                        "team_a_score": payload.team_a_score,
                        "team_b_score": payload.team_b_score,
                        "match_status": payload.match_status,
                        "finished_at": finished_at,
                    },
                )
            ).mappings().first()

        await self._session.commit()
        return GameMatchItem(**dict(row))

    async def create_substitution(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: CreateSubstitutionRequest,
    ) -> SubstitutionItem:
        await self._get_game_and_check_access(tg_user_id, game_id)
        if payload.outgoing_player_id == payload.incoming_player_id:
            raise _bad_request("Outgoing and incoming players must differ")

        credit_id = payload.credit_player_id or payload.outgoing_player_id

        row = (
            await self._session.execute(
                text(
                    """
                    INSERT INTO public.match_substitutions (
                        game_id, match_id, team_id, set_number,
                        outgoing_player_id, incoming_player_id,
                        played_full_set, credit_player_id
                    )
                    VALUES (
                        :game_id, :match_id, :team_id, :set_number,
                        :outgoing_player_id, :incoming_player_id,
                        :played_full_set, :credit_player_id
                    )
                    RETURNING
                        id, game_id, match_id, team_id, set_number,
                        outgoing_player_id, incoming_player_id,
                        played_full_set, credit_player_id, created_at
                    """
                ),
                {
                    "game_id": str(game_id),
                    "match_id": str(payload.match_id),
                    "team_id": str(payload.team_id),
                    "set_number": payload.set_number,
                    "outgoing_player_id": str(payload.outgoing_player_id),
                    "incoming_player_id": str(payload.incoming_player_id),
                    "played_full_set": payload.played_full_set,
                    "credit_player_id": str(credit_id),
                },
            )
        ).mappings().first()

        await self._session.commit()
        return SubstitutionItem(**dict(row))

    async def record_action(
        self,
        tg_user_id: int,
        game_id: UUID,
        payload: RecordActionRequest,
    ) -> ActionLogItem:
        await self._get_game_and_check_access(tg_user_id, game_id)

        action_row = (
            await self._session.execute(
                text("SELECT id, title, points FROM public.community_actions WHERE id = :action_id"),
                {"action_id": str(payload.action_id)},
            )
        ).mappings().first()
        if not action_row:
            raise NotFoundError("Action not found")

        if payload.match_id is not None and payload.increment_score_team_id is not None:
            match_row = (
                await self._session.execute(
                    text("SELECT team_a_id, team_b_id FROM public.game_matches WHERE id = :match_id AND game_id = :game_id"),
                    {"match_id": str(payload.match_id), "game_id": str(game_id)},
                )
            ).mappings().first()
            if match_row:
                if match_row["team_a_id"] == payload.increment_score_team_id:
                    await self._session.execute(
                        text("UPDATE public.game_matches SET team_a_score = team_a_score + 1 WHERE id = :match_id"),
                        {"match_id": str(payload.match_id)},
                    )
                elif match_row["team_b_id"] == payload.increment_score_team_id:
                    await self._session.execute(
                        text("UPDATE public.game_matches SET team_b_score = team_b_score + 1 WHERE id = :match_id"),
                        {"match_id": str(payload.match_id)},
                    )

        log_row = (
            await self._session.execute(
                text(
                    """
                    INSERT INTO public.game_action_logs (game_id, match_id, action_id, player_id, details)
                    VALUES (:game_id, :match_id, :action_id, :player_id, CAST(:details AS jsonb))
                    RETURNING id, game_id, match_id, action_id, player_id, details, created_at
                    """
                ),
                {
                    "game_id": str(game_id),
                    "match_id": str(payload.match_id) if payload.match_id else None,
                    "action_id": str(payload.action_id),
                    "player_id": str(payload.player_id) if payload.player_id else None,
                    "details": json.dumps(payload.details),
                },
            )
        ).mappings().first()

        player_name: str | None = None
        if payload.player_id is not None:
            p_row = (
                await self._session.execute(
                    text("SELECT name FROM public.players WHERE id = :player_id"),
                    {"player_id": str(payload.player_id)},
                )
            ).mappings().first()
            player_name = p_row["name"] if p_row else None

        await self._session.commit()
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

    async def undo_action(
        self,
        tg_user_id: int,
        game_id: UUID,
        action_log_id: UUID,
    ) -> None:
        await self._get_game_and_check_access(tg_user_id, game_id)
        deleted = (
            await self._session.execute(
                text(
                    """
                    DELETE FROM public.game_action_logs
                    WHERE id = :log_id AND game_id = :game_id
                    RETURNING id
                    """
                ),
                {"log_id": str(action_log_id), "game_id": str(game_id)},
            )
        ).first()
        if not deleted:
            raise NotFoundError("Action log entry not found")
        await self._session.commit()