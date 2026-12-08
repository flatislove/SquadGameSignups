from __future__ import annotations

import json
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


class MatchTrackerRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def commit(self) -> None:
        await self._session.commit()

    async def rollback(self) -> None:
        await self._session.rollback()

    async def list_community_games(self, community_id: UUID) -> list[dict[str, Any]]:
        rows = (
            await self._session.execute(
                text(
                    """
                    SELECT
                        g.id,
                        g.community_id,
                        g.preset_id,
                        g.title,
                        g.game_date,
                        g.start_time,
                        g.end_time,
                        COALESCE(p.default_player_limit, 18)::int AS player_limit,
                        COALESCE(p.default_entry_fee, 0)::numeric(12, 2) AS entry_fee,
                        COALESCE(p.organizer_name, '') AS organizer_name,
                        COALESCE(p.payment_details, '') AS payment_details,
                        g.status::text AS status,
                        COUNT(*) FILTER (WHERE gs.signup_status = 'confirmed')::int AS confirmed_count,
                        COUNT(*) FILTER (WHERE gs.signup_status = 'reserve')::int AS reserve_count,
                        a.status::text AS announcement_status
                    FROM public.games g
                    LEFT JOIN LATERAL (
                        SELECT
                            cgp.default_player_limit,
                            cgp.default_entry_fee,
                            cgp.organizer_name,
                            cgp.payment_details
                        FROM public.community_game_presets cgp
                        WHERE cgp.community_id = g.community_id
                          AND (
                              (g.preset_id IS NOT NULL AND cgp.id = g.preset_id)
                              OR g.preset_id IS NULL
                          )
                        ORDER BY
                            (g.preset_id IS NOT NULL AND cgp.id = g.preset_id) DESC,
                            cgp.is_default DESC,
                            cgp.created_at ASC
                        LIMIT 1
                    ) p ON TRUE
                    LEFT JOIN public.game_signups gs
                        ON gs.game_id = g.id AND gs.community_id = g.community_id
                    LEFT JOIN public.announcements a
                        ON a.game_id = g.id
                    WHERE g.community_id = :community_id
                      AND g.status IN ('scheduled', 'open', 'live', 'closed')
                    GROUP BY
                        g.id,
                        p.default_player_limit,
                        p.default_entry_fee,
                        p.organizer_name,
                        p.payment_details,
                        a.status
                    ORDER BY g.game_date DESC, g.start_time DESC, g.created_at DESC
                    """
                ),
                {"community_id": str(community_id)},
            )
        ).mappings().all()
        return [dict(r) for r in rows]

    async def get_game_with_community_settings(self, game_id: UUID) -> dict[str, Any] | None:
        row = (
            await self._session.execute(
                text(
                    """
                    SELECT
                        g.id,
                        g.community_id,
                        g.preset_id,
                        g.title,
                        g.game_date,
                        g.start_time,
                        g.end_time,
                        COALESCE(p.default_player_limit, 18)::int AS player_limit,
                        COALESCE(p.default_entry_fee, 0)::numeric(12, 2) AS entry_fee,
                        COALESCE(p.organizer_name, '') AS organizer_name,
                        COALESCE(p.payment_details, '') AS payment_details,
                        g.status::text AS status,
                        '{}'::jsonb AS settings
                    FROM public.games g
                    JOIN public.communities c ON c.id = g.community_id
                    LEFT JOIN LATERAL (
                        SELECT
                            cgp.default_player_limit,
                            cgp.default_entry_fee,
                            cgp.organizer_name,
                            cgp.payment_details
                        FROM public.community_game_presets cgp
                        WHERE cgp.community_id = g.community_id
                          AND (
                              (g.preset_id IS NOT NULL AND cgp.id = g.preset_id)
                              OR g.preset_id IS NULL
                          )
                        ORDER BY
                            (g.preset_id IS NOT NULL AND cgp.id = g.preset_id) DESC,
                            cgp.is_default DESC,
                            cgp.created_at ASC
                        LIMIT 1
                    ) p ON TRUE
                    WHERE g.id = :game_id
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().first()
        return dict(row) if row else None

    async def has_game_teams(self, game_id: UUID) -> bool:
        row = (
            await self._session.execute(
                text("SELECT id FROM public.game_teams WHERE game_id = :game_id LIMIT 1"),
                {"game_id": str(game_id)},
            )
        ).first()
        return row is not None

    async def insert_game_team_if_absent(self, game_id: UUID, name: str) -> None:
        existing = (
            await self._session.execute(
                text(
                    """
                    SELECT id
                    FROM public.game_teams
                    WHERE game_id = :game_id AND name = :name
                    ORDER BY created_at ASC, id ASC
                    LIMIT 1
                    """
                ),
                {"game_id": str(game_id), "name": name},
            )
        ).first()
        if existing:
            return

        await self._session.execute(
            text(
                """
                INSERT INTO public.game_teams (game_id, name)
                VALUES (:game_id, :name)
                """
            ),
            {"game_id": str(game_id), "name": name},
        )

    async def get_scoreboard_info(self, game_id: UUID, community_id: UUID) -> dict[str, Any] | None:
        row = (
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
        return dict(row) if row else None

    async def list_game_signups(self, game_id: UUID) -> list[dict[str, Any]]:
        rows = (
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
        return [dict(r) for r in rows]

    async def list_community_actions(self, community_id: UUID) -> list[dict[str, Any]]:
        rows = (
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
        return [dict(r) for r in rows]

    async def get_community_action(
        self,
        action_id: UUID,
        community_id: UUID,
    ) -> dict[str, Any] | None:
        row = (
            await self._session.execute(
                text(
                    """
                    SELECT id, title, points
                    FROM public.community_actions
                    WHERE id = :action_id AND community_id = :community_id
                    """
                ),
                {"action_id": str(action_id), "community_id": str(community_id)},
            )
        ).mappings().first()
        return dict(row) if row else None

    async def list_game_teams(self, game_id: UUID) -> list[dict[str, Any]]:
        rows = (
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
        return [dict(r) for r in rows]

    async def list_game_lineups(self, game_id: UUID) -> list[dict[str, Any]]:
        rows = (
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
        return [dict(r) for r in rows]

    async def update_game_team_name(
        self,
        game_id: UUID,
        team_id: UUID,
        name: str,
    ) -> dict[str, Any] | None:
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
                    "team_id": str(team_id),
                    "game_id": str(game_id),
                    "name": name,
                },
            )
        ).mappings().first()
        return dict(row) if row else None

    async def upsert_game_team_by_name(self, game_id: UUID, name: str) -> dict[str, Any]:
        existing = (
            await self._session.execute(
                text(
                    """
                    SELECT id, game_id, name
                    FROM public.game_teams
                    WHERE game_id = :game_id AND name = :name
                    ORDER BY created_at ASC, id ASC
                    LIMIT 1
                    """
                ),
                {"game_id": str(game_id), "name": name},
            )
        ).mappings().first()
        if existing:
            return dict(existing)

        row = (
            await self._session.execute(
                text(
                    """
                    INSERT INTO public.game_teams (game_id, name)
                    VALUES (:game_id, :name)
                    RETURNING id, game_id, name
                    """
                ),
                {"game_id": str(game_id), "name": name},
            )
        ).mappings().first()
        return dict(row)

    async def delete_team_lineups(self, game_id: UUID, team_id: UUID) -> None:
        await self._session.execute(
            text("DELETE FROM public.game_lineups WHERE game_id = :game_id AND team_id = :team_id"),
            {"game_id": str(game_id), "team_id": str(team_id)},
        )

    async def upsert_game_lineup(self, game_id: UUID, team_id: UUID, player_id: UUID) -> None:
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
                "player_id": str(player_id),
            },
        )

    async def list_game_matches(self, game_id: UUID) -> list[dict[str, Any]]:
        rows = (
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
        return [dict(r) for r in rows]

    async def find_open_match_id(
        self,
        game_id: UUID,
        match_order: int,
        set_number: int,
    ) -> UUID | None:
        row = (
            await self._session.execute(
                text(
                    """
                    SELECT id
                    FROM public.game_matches
                    WHERE game_id = :game_id
                      AND match_order = :match_order
                      AND set_number = :set_number
                      AND match_status <> 'finished'
                    ORDER BY created_at DESC
                    LIMIT 1
                    """
                ),
                {
                    "game_id": str(game_id),
                    "match_order": match_order,
                    "set_number": set_number,
                },
            )
        ).mappings().first()
        return row["id"] if row else None

    async def create_live_match(
        self,
        game_id: UUID,
        team_a_id: UUID,
        team_b_id: UUID,
        match_order: int,
        set_number: int,
    ) -> UUID:
        row = (
            await self._session.execute(
                text(
                    """
                    INSERT INTO public.game_matches (
                        game_id, team_a_id, team_b_id, match_order, set_number,
                        team_a_score, team_b_score, match_status
                    )
                    VALUES (
                        :game_id, :team_a_id, :team_b_id, :match_order, :set_number,
                        0, 0, CAST('live' AS public.match_status)
                    )
                    RETURNING id
                    """
                ),
                {
                    "game_id": str(game_id),
                    "team_a_id": str(team_a_id),
                    "team_b_id": str(team_b_id),
                    "match_order": match_order,
                    "set_number": set_number,
                },
            )
        ).mappings().first()
        return row["id"]

    async def update_game_match(
        self,
        game_id: UUID,
        match_id: UUID,
        team_a_id: UUID,
        team_b_id: UUID,
        match_order: int,
        set_number: int,
        team_a_score: int,
        team_b_score: int,
        match_status: str,
        finished_at: Any,
    ) -> dict[str, Any] | None:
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
                    "match_id": str(match_id),
                    "game_id": str(game_id),
                    "team_a_id": str(team_a_id),
                    "team_b_id": str(team_b_id),
                    "match_order": match_order,
                    "set_number": set_number,
                    "team_a_score": team_a_score,
                    "team_b_score": team_b_score,
                    "match_status": match_status,
                    "finished_at": finished_at,
                },
            )
        ).mappings().first()
        return dict(row) if row else None

    async def insert_game_match(
        self,
        game_id: UUID,
        team_a_id: UUID,
        team_b_id: UUID,
        match_order: int,
        set_number: int,
        team_a_score: int,
        team_b_score: int,
        match_status: str,
        finished_at: Any,
    ) -> dict[str, Any]:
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
                    "team_a_id": str(team_a_id),
                    "team_b_id": str(team_b_id),
                    "match_order": match_order,
                    "set_number": set_number,
                    "team_a_score": team_a_score,
                    "team_b_score": team_b_score,
                    "match_status": match_status,
                    "finished_at": finished_at,
                },
            )
        ).mappings().first()
        return dict(row)

    async def list_game_substitutions(self, game_id: UUID) -> list[dict[str, Any]]:
        rows = (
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
        return [dict(r) for r in rows]

    async def insert_substitution(
        self,
        game_id: UUID,
        match_id: UUID,
        team_id: UUID,
        set_number: int,
        outgoing_player_id: UUID,
        incoming_player_id: UUID,
        played_full_set: bool,
        credit_player_id: UUID,
    ) -> dict[str, Any]:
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
                    "match_id": str(match_id),
                    "team_id": str(team_id),
                    "set_number": set_number,
                    "outgoing_player_id": str(outgoing_player_id),
                    "incoming_player_id": str(incoming_player_id),
                    "played_full_set": played_full_set,
                    "credit_player_id": str(credit_player_id),
                },
            )
        ).mappings().first()
        return dict(row)

    async def list_game_action_logs(self, game_id: UUID, limit: int = 100) -> list[dict[str, Any]]:
        rows = (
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
                    LIMIT :limit
                    """
                ),
                {"game_id": str(game_id), "limit": limit},
            )
        ).mappings().all()
        return [dict(r) for r in rows]

    async def increment_match_score_for_team(
        self,
        game_id: UUID,
        match_id: UUID,
        team_id: UUID,
    ) -> None:
        match_row = (
            await self._session.execute(
                text(
                    """
                    SELECT team_a_id, team_b_id
                    FROM public.game_matches
                    WHERE id = :match_id AND game_id = :game_id
                    """
                ),
                {"match_id": str(match_id), "game_id": str(game_id)},
            )
        ).mappings().first()
        if not match_row:
            return

        if UUID(str(match_row["team_a_id"])) == team_id:
            await self._session.execute(
                text(
                    """
                    UPDATE public.game_matches
                    SET team_a_score = team_a_score + 1
                    WHERE id = :match_id AND game_id = :game_id
                    """
                ),
                {"match_id": str(match_id), "game_id": str(game_id)},
            )
        elif UUID(str(match_row["team_b_id"])) == team_id:
            await self._session.execute(
                text(
                    """
                    UPDATE public.game_matches
                    SET team_b_score = team_b_score + 1
                    WHERE id = :match_id AND game_id = :game_id
                    """
                ),
                {"match_id": str(match_id), "game_id": str(game_id)},
            )

    async def insert_action_log(
        self,
        game_id: UUID,
        match_id: UUID | None,
        action_id: UUID,
        player_id: UUID | None,
        details: dict[str, Any],
    ) -> dict[str, Any]:
        row = (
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
                    "match_id": str(match_id) if match_id else None,
                    "action_id": str(action_id),
                    "player_id": str(player_id) if player_id else None,
                    "details": json.dumps(details),
                },
            )
        ).mappings().first()
        return dict(row)

    async def get_player_name(self, player_id: UUID) -> str | None:
        row = (
            await self._session.execute(
                text("SELECT name FROM public.players WHERE id = :player_id"),
                {"player_id": str(player_id)},
            )
        ).mappings().first()
        return row["name"] if row else None

    async def delete_action_log(self, game_id: UUID, action_log_id: UUID) -> bool:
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
        return deleted is not None

    async def delete_latest_action_log_for_match(
        self,
        game_id: UUID,
        match_id: UUID | None,
    ) -> dict[str, Any] | None:
        if match_id is not None:
            row = (
                await self._session.execute(
                    text(
                        """
                        DELETE FROM public.game_action_logs
                        WHERE id = (
                            SELECT id
                            FROM public.game_action_logs
                            WHERE game_id = :game_id AND match_id = :match_id
                            ORDER BY created_at DESC
                            LIMIT 1
                        )
                        RETURNING id, game_id, match_id, action_id, player_id, details, created_at
                        """
                    ),
                    {"game_id": str(game_id), "match_id": str(match_id)},
                )
            ).mappings().first()
            return dict(row) if row else None

        row = (
            await self._session.execute(
                text(
                    """
                    DELETE FROM public.game_action_logs
                    WHERE id = (
                        SELECT id
                        FROM public.game_action_logs
                        WHERE game_id = :game_id AND match_id IS NULL
                        ORDER BY created_at DESC
                        LIMIT 1
                    )
                    RETURNING id, game_id, match_id, action_id, player_id, details, created_at
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().first()
        return dict(row) if row else None
