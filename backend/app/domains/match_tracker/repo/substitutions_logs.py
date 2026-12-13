from __future__ import annotations

import json
import logging
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)


def _serialize_details(details: dict[str, Any] | None) -> str:
    if not details:
        return "{}"
    if not isinstance(details, dict):
        return json.dumps({"value": details}, ensure_ascii=False, default=str)
    return json.dumps(details, ensure_ascii=False, default=str)


class SubstitutionsLogsRepoMixin:
    _session: AsyncSession

    async def list_game_substitutions(self, game_id: UUID) -> list[dict[str, Any]]:
        rows = (
            await self._session.execute(
                text(
                    """
                    SELECT
                        ms.id,
                        gm.game_id,
                        ms.match_id,
                        ms.team_id,
                        ms.outgoing_player_id,
                        ms.incoming_player_id,
                        false::boolean AS played_full_set,
                        ms.outgoing_player_id AS credit_player_id,
                        ms.created_at
                    FROM public.match_substitutions ms
                    JOIN public.game_matches gm ON gm.id = ms.match_id
                    WHERE gm.game_id = :game_id
                    ORDER BY ms.created_at DESC, ms.id DESC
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
                        match_id, team_id,
                        outgoing_player_id, incoming_player_id
                    )
                    VALUES (
                        :match_id, :team_id,
                        :outgoing_player_id, :incoming_player_id
                    )
                    RETURNING
                        id, match_id, team_id,
                        outgoing_player_id, incoming_player_id,
                        created_at
                    """
                ),
                {
                    "match_id": str(match_id),
                    "team_id": str(team_id),
                    "outgoing_player_id": str(outgoing_player_id),
                    "incoming_player_id": str(incoming_player_id),
                },
            )
        ).mappings().first()
        if row is None:
            raise RuntimeError("Failed to insert substitution into public.match_substitutions")
        result = dict(row)
        result["game_id"] = game_id
        result["played_full_set"] = bool(played_full_set)
        result["credit_player_id"] = credit_player_id
        return result

    async def list_game_action_logs(self, game_id: UUID, limit: int = 100) -> list[dict[str, Any]]:
        try:
            raw_limit = int(limit)
        except (TypeError, ValueError):
            raw_limit = 100
        safe_limit = max(1, min(raw_limit, 500))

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
                    ORDER BY l.created_at DESC, l.id DESC
                    LIMIT :limit
                    """
                ),
                {"game_id": str(game_id), "limit": safe_limit},
            )
        ).mappings().all()
        return [dict(r) for r in rows]

    async def insert_action_log(
        self,
        game_id: UUID,
        match_id: UUID | None,
        action_id: UUID,
        player_id: UUID | None,
        details: dict[str, Any] | None,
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
                    "match_id": str(match_id) if match_id is not None else None,
                    "action_id": str(action_id),
                    "player_id": str(player_id) if player_id is not None else None,
                    "details": _serialize_details(details),
                },
            )
        ).mappings().first()
        if row is None:
            raise RuntimeError("Failed to insert action log into public.game_action_logs")
        return dict(row)

    async def update_action_log(
        self,
        game_id: UUID,
        action_log_id: UUID,
        *,
        match_id: UUID | None,
        action_id: UUID,
        player_id: UUID | None,
        details: dict[str, Any] | None,
    ) -> dict[str, Any] | None:
        row = (
            await self._session.execute(
                text(
                    """
                    UPDATE public.game_action_logs
                    SET
                        match_id = :match_id,
                        action_id = :action_id,
                        player_id = :player_id,
                        details = CAST(:details AS jsonb)
                    WHERE id = :log_id AND game_id = :game_id
                    RETURNING id, game_id, match_id, action_id, player_id, details, created_at
                    """
                ),
                {
                    "log_id": str(action_log_id),
                    "game_id": str(game_id),
                    "match_id": str(match_id) if match_id is not None else None,
                    "action_id": str(action_id),
                    "player_id": str(player_id) if player_id is not None else None,
                    "details": _serialize_details(details),
                },
            )
        ).mappings().first()
        return dict(row) if row is not None else None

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
        match_predicate = "AND match_id = :match_id" if match_id is not None else "AND match_id IS NULL"
        params: dict[str, Any] = {"game_id": str(game_id)}
        if match_id is not None:
            params["match_id"] = str(match_id)

        row = (
            await self._session.execute(
                text(
                    f"""
                    WITH target AS (
                        SELECT id
                        FROM public.game_action_logs
                        WHERE game_id = :game_id
                          {match_predicate}
                        ORDER BY created_at DESC, id DESC
                        LIMIT 1
                        FOR UPDATE SKIP LOCKED
                    )
                    DELETE FROM public.game_action_logs l
                    USING target
                    WHERE l.id = target.id
                    RETURNING l.id, l.game_id, l.match_id, l.action_id, l.player_id, l.details, l.created_at
                    """
                ),
                params,
            )
        ).mappings().first()
        return dict(row) if row is not None else None
