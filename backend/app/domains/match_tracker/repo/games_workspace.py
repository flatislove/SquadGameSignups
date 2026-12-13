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


def _parse_optional_int(value: Any) -> int | None:
    if value is None:
        return None
    raw = str(value).strip()
    if not raw:
        return None
    try:
        return int(raw)
    except ValueError:
        return None


class GamesWorkspaceRepoMixin:
    _session: AsyncSession
    _live_table_storage_ready: bool = False

    @staticmethod
    def _extract_preset_fields(
        preset: dict[str, Any] | None,
    ) -> tuple[int, Decimal, str, str, dict[str, Any]]:
        raw_limit = preset.get("default_player_limit") if preset else None
        raw_fee = preset.get("default_entry_fee") if preset else None
        organizer_name = str((preset.get("organizer_name") if preset else None) or "").strip()
        payment_details = str((preset.get("payment_details") if preset else None) or "").strip()
        raw_settings = preset.get("settings") if preset else None
        preset_settings = dict(raw_settings) if isinstance(raw_settings, dict) else {}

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

        return player_limit, entry_fee, organizer_name, payment_details, preset_settings

    async def _ensure_live_table_storage(self) -> None:
        if getattr(self, "_live_table_storage_ready", False):
            return
        await self._session.execute(
            text(
                """
                CREATE TABLE IF NOT EXISTS public.game_live_tables (
                    game_id uuid PRIMARY KEY REFERENCES public.games(id) ON DELETE CASCADE,
                    chat_id bigint,
                    message_id bigint,
                    live_table_url text,
                    updated_at timestamptz NOT NULL DEFAULT now()
                )
                """
            )
        )
        self._live_table_storage_ready = True

    async def get_game_live_table_meta(self, game_id: UUID) -> dict[str, Any] | None:
        await self._ensure_live_table_storage()
        row = (
            await self._session.execute(
                text(
                    """
                    SELECT game_id, chat_id, message_id, live_table_url, updated_at
                    FROM public.game_live_tables
                    WHERE game_id = :game_id
                    """
                ),
                {"game_id": str(game_id)},
            )
        ).mappings().first()
        return dict(row) if row is not None else None

    async def update_game_live_table_meta(
        self,
        game_id: UUID,
        live_table_meta: dict[str, Any],
    ) -> None:
        await self._ensure_live_table_storage()
        parsed_chat_id = _parse_optional_int(live_table_meta.get("chat_id"))
        parsed_message_id = _parse_optional_int(live_table_meta.get("message_id"))
        raw_url = live_table_meta.get("live_table_url") or live_table_meta.get("url")
        live_table_url = str(raw_url).strip() if raw_url else None

        await self._session.execute(
            text(
                """
                INSERT INTO public.game_live_tables (
                    game_id, chat_id, message_id, live_table_url, updated_at
                )
                VALUES (
                    :game_id, :chat_id, :message_id, :live_table_url, now()
                )
                ON CONFLICT (game_id) DO UPDATE SET
                    chat_id = COALESCE(EXCLUDED.chat_id, public.game_live_tables.chat_id),
                    message_id = COALESCE(EXCLUDED.message_id, public.game_live_tables.message_id),
                    live_table_url = COALESCE(
                        EXCLUDED.live_table_url,
                        public.game_live_tables.live_table_url
                    ),
                    updated_at = now()
                """
            ),
            {
                "game_id": str(game_id),
                "chat_id": parsed_chat_id,
                "message_id": parsed_message_id,
                "live_table_url": live_table_url or None,
            },
        )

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

            player_limit, entry_fee, organizer_name, payment_details, _ = self._extract_preset_fields(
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
        player_limit, entry_fee, organizer_name, payment_details, preset_settings = (
            self._extract_preset_fields(preset)
        )
        item["player_limit"] = player_limit
        item["entry_fee"] = entry_fee
        item["organizer_name"] = organizer_name
        item["payment_details"] = payment_details

        settings_dict = dict(preset_settings)
        raw_item_settings = item.get("settings")
        if isinstance(raw_item_settings, dict):
            settings_dict.update(raw_item_settings)

        try:
            live_meta = await self.get_game_live_table_meta(game_id)
            if live_meta:
                settings_dict["live_table"] = {
                    "chat_id": live_meta.get("chat_id"),
                    "message_id": live_meta.get("message_id"),
                    "url": live_meta.get("live_table_url"),
                    "live_table_url": live_meta.get("live_table_url"),
                }
                if live_meta.get("chat_id") is not None:
                    item["chat_id"] = live_meta.get("chat_id")
                if live_meta.get("message_id") is not None:
                    item["message_id"] = live_meta.get("message_id")
                if live_meta.get("live_table_url"):
                    item["live_table_url"] = live_meta.get("live_table_url")
        except Exception:
            logger.debug("Could not load live_table metadata for game_id=%s", game_id, exc_info=True)

        item["settings"] = settings_dict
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
