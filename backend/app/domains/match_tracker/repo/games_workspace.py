from __future__ import annotations

from decimal import Decimal, InvalidOperation
import logging
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.games.presets import (
    load_presets_by_community,
    resolve_community_preset,
)

logger = logging.getLogger(__name__)


def _parse_uuid(value: Any) -> UUID | None:
    if value is None:
        return None
    if isinstance(value, UUID):
        return value
    return UUID(str(value))


class GamesWorkspaceRepoMixin:
    _session: AsyncSession

    @staticmethod
    def _extract_preset_fields(
        preset: dict[str, Any] | None,
    ) -> tuple[int, Decimal, str, str]:
        raw_limit = preset.get("default_player_limit") if preset else None
        raw_fee = preset.get("default_entry_fee") if preset else None
        organizer_name = str((preset.get("organizer_name") if preset else None) or "").strip()
        payment_details = str((preset.get("payment_details") if preset else None) or "").strip()

        try:
            player_limit = max(1, int(raw_limit)) if raw_limit is not None else 18
        except (TypeError, ValueError):
            player_limit = 18

        if raw_fee is not None:
            try:
                entry_fee = Decimal(str(raw_fee).strip().replace(",", "."))
            except (InvalidOperation, ValueError):
                entry_fee = Decimal("0.00")
        else:
            entry_fee = Decimal("0.00")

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
                        COUNT(*) FILTER (WHERE gs.signup_status::text = 'confirmed')::int AS confirmed_count,
                        COUNT(*) FILTER (WHERE gs.signup_status::text = 'reserve')::int AS reserve_count,
                        a.status::text AS announcement_status
                    FROM public.games g
                    LEFT JOIN public.game_signups gs
                        ON gs.game_id = g.id AND gs.community_id = g.community_id
                    LEFT JOIN public.announcements a
                        ON a.game_id = g.id
                    WHERE g.community_id = :community_id
                      AND g.status::text IN ('draft', 'scheduled', 'open', 'live', 'closed', 'cancelled')
                    GROUP BY
                        g.id,
                        g.community_id,
                        g.preset_id,
                        g.title,
                        g.game_date,
                        g.start_time,
                        g.end_time,
                        g.status,
                        g.created_at,
                        a.status
                    ORDER BY g.game_date DESC, g.start_time DESC, g.created_at DESC, g.id DESC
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
            preset_id = _parse_uuid(item.get("preset_id"))
            preset = presets_by_id.get(preset_id) if preset_id is not None else None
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
        if row is None:
            return None

        item = dict(row)
        community_id = _parse_uuid(item.get("community_id"))
        if community_id is None:
            return None
        preset_id = _parse_uuid(item.get("preset_id"))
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
                    ORDER BY (active_game_id = :game_id) DESC, updated_at DESC, id DESC
                    LIMIT 1
                    """
                ),
                {"game_id": str(game_id), "community_id": str(community_id)},
            )
        ).mappings().first()
        return dict(row) if row is not None else None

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
                      AND gs.signup_status::text <> 'cancelled'
                    ORDER BY
                        CASE gs.signup_status::text WHEN 'confirmed' THEN 0 ELSE 1 END,
                        gs.created_at ASC,
                        gs.id ASC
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
                    ORDER BY created_at ASC, title ASC, id ASC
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
        return dict(row) if row is not None else None

    async def get_player_name(self, player_id: UUID) -> str | None:
        row = (
            await self._session.execute(
                text("SELECT name FROM public.players WHERE id = :player_id"),
                {"player_id": str(player_id)},
            )
        ).mappings().first()
        if row is None:
            return None
        name = row.get("name")
        return str(name) if name is not None else None
