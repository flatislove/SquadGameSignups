from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.games.presets import (
    load_presets_by_community,
    resolve_community_preset,
)


class GamesWorkspaceRepoMixin:
    _session: AsyncSession

    @staticmethod
    def _extract_preset_fields(
        preset: dict[str, Any] | None,
    ) -> tuple[int, float, str, str]:
        raw_limit = preset.get("default_player_limit") if preset else None
        raw_fee = preset.get("default_entry_fee") if preset else None
        organizer_name = str((preset.get("organizer_name") if preset else None) or "")
        payment_details = str((preset.get("payment_details") if preset else None) or "")

        player_limit = int(raw_limit) if raw_limit is not None else 18
        entry_fee = float(raw_fee) if raw_fee is not None else 0.0
        return player_limit, entry_fee, organizer_name, payment_details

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
                    GROUP BY
                        g.id,
                        a.status
                    ORDER BY g.game_date DESC, g.start_time DESC, g.created_at DESC
                    """
                ),
                {"community_id": str(community_id)},
            )
        ).mappings().all()

        presets_by_id, default_presets_by_community = await load_presets_by_community(
            self._session,
            [community_id],
        )

        items: list[dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            preset = (
                presets_by_id.get(item["preset_id"])
                if item.get("preset_id") is not None
                else None
            )
            if preset is None:
                preset = default_presets_by_community.get(community_id)

            player_limit, entry_fee, organizer_name, payment_details = self._extract_preset_fields(
                preset
            )
            item["player_limit"] = player_limit
            item["entry_fee"] = entry_fee
            item["organizer_name"] = organizer_name
            item["payment_details"] = payment_details
            items.append(item)

        return items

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
                        g.status::text AS status,
                        '{}'::jsonb AS settings
                    FROM public.games g
                    WHERE g.id = :game_id
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().first()
        if not row:
            return None

        item = dict(row)
        community_id = (
            item["community_id"]
            if isinstance(item["community_id"], UUID)
            else UUID(str(item["community_id"]))
        )
        preset_id = (
            item["preset_id"]
            if isinstance(item["preset_id"], UUID) or item["preset_id"] is None
            else UUID(str(item["preset_id"]))
        )
        preset = await resolve_community_preset(
            self._session,
            community_id,
            preset_id,
            raise_if_missing=False,
        )
        player_limit, entry_fee, organizer_name, payment_details = self._extract_preset_fields(
            preset
        )
        item["player_limit"] = player_limit
        item["entry_fee"] = entry_fee
        item["organizer_name"] = organizer_name
        item["payment_details"] = payment_details
        return item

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
