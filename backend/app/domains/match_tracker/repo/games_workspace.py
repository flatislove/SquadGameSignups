from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


class GamesWorkspaceRepoMixin:
    _session: AsyncSession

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
                        COALESCE(p.gender::text, 'unknown') AS gender,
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

    async def get_player_name(self, player_id: UUID) -> str | None:
        row = (
            await self._session.execute(
                text("SELECT name FROM public.players WHERE id = :player_id"),
                {"player_id": str(player_id)},
            )
        ).mappings().first()
        return row["name"] if row else None
