from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now

logger = logging.getLogger(__name__)

_ALLOWED_MATCH_STATUSES = frozenset({"pending", "scheduled", "live", "finished"})


def _normalize_match_status(value: str | None) -> str:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned in _ALLOWED_MATCH_STATUSES:
            return cleaned
    return "pending"


def _resolve_finished_at(clean_status: str, finished_at: Any) -> Any:
    if clean_status == "finished":
        return utc_now() if finished_at is None else finished_at
    return None


class MatchesRepoMixin:
    _session: AsyncSession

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
                        team_a_score,
                        team_b_score,
                        match_status::text AS match_status,
                        finished_at
                    FROM public.game_matches
                    WHERE game_id = :game_id
                    ORDER BY match_order ASC, created_at ASC, id ASC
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
    ) -> UUID | None:
        row = (
            await self._session.execute(
                text(
                    """
                    SELECT id
                    FROM public.game_matches
                    WHERE game_id = :game_id
                      AND match_order = :match_order
                      AND match_status::text <> 'finished'
                    ORDER BY created_at DESC, id DESC
                    LIMIT 1
                    """
                ),
                {
                    "game_id": str(game_id),
                    "match_order": int(match_order),
                },
            )
        ).mappings().first()
        if row is None or row.get("id") is None:
            return None
        return UUID(str(row["id"]))

    async def create_live_match(
        self,
        game_id: UUID,
        team_a_id: UUID,
        team_b_id: UUID,
        match_order: int,
    ) -> UUID:
        row = (
            await self._session.execute(
                text(
                    """
                    INSERT INTO public.game_matches (
                        game_id, team_a_id, team_b_id, match_order,
                        team_a_score, team_b_score, match_status
                    )
                    VALUES (
                        :game_id, :team_a_id, :team_b_id, :match_order,
                        0, 0, CAST('live' AS public.match_status)
                    )
                    RETURNING id
                    """
                ),
                {
                    "game_id": str(game_id),
                    "team_a_id": str(team_a_id),
                    "team_b_id": str(team_b_id),
                    "match_order": int(match_order),
                },
            )
        ).mappings().first()
        if row is None or row.get("id") is None:
            raise RuntimeError(f"Failed to create live match for game_id={game_id}")
        return UUID(str(row["id"]))

    async def update_game_match(
        self,
        game_id: UUID,
        match_id: UUID,
        team_a_id: UUID,
        team_b_id: UUID,
        match_order: int,
        team_a_score: int,
        team_b_score: int,
        match_status: str,
        finished_at: Any,
    ) -> dict[str, Any] | None:
        clean_status = _normalize_match_status(match_status)
        resolved_finished_at = _resolve_finished_at(clean_status, finished_at)
        row = (
            await self._session.execute(
                text(
                    """
                    UPDATE public.game_matches
                    SET
                        team_a_id = :team_a_id,
                        team_b_id = :team_b_id,
                        match_order = :match_order,
                        team_a_score = :team_a_score,
                        team_b_score = :team_b_score,
                        match_status = CAST(:match_status AS public.match_status),
                        finished_at = :finished_at
                    WHERE id = :match_id AND game_id = :game_id
                    RETURNING
                        id, game_id, team_a_id, team_b_id, match_order,
                        team_a_score, team_b_score, match_status::text AS match_status, finished_at
                    """
                ),
                {
                    "match_id": str(match_id),
                    "game_id": str(game_id),
                    "team_a_id": str(team_a_id),
                    "team_b_id": str(team_b_id),
                    "match_order": int(match_order),
                    "team_a_score": max(0, int(team_a_score)),
                    "team_b_score": max(0, int(team_b_score)),
                    "match_status": clean_status,
                    "finished_at": resolved_finished_at,
                },
            )
        ).mappings().first()
        return dict(row) if row is not None else None

    async def insert_game_match(
        self,
        game_id: UUID,
        team_a_id: UUID,
        team_b_id: UUID,
        match_order: int,
        team_a_score: int,
        team_b_score: int,
        match_status: str,
        finished_at: Any,
    ) -> dict[str, Any]:
        clean_status = _normalize_match_status(match_status)
        resolved_finished_at = _resolve_finished_at(clean_status, finished_at)
        row = (
            await self._session.execute(
                text(
                    """
                    INSERT INTO public.game_matches (
                        game_id, team_a_id, team_b_id, match_order,
                        team_a_score, team_b_score, match_status, finished_at
                    )
                    VALUES (
                        :game_id, :team_a_id, :team_b_id, :match_order,
                        :team_a_score, :team_b_score, CAST(:match_status AS public.match_status), :finished_at
                    )
                    RETURNING
                        id, game_id, team_a_id, team_b_id, match_order,
                        team_a_score, team_b_score, match_status::text AS match_status, finished_at
                    """
                ),
                {
                    "game_id": str(game_id),
                    "team_a_id": str(team_a_id),
                    "team_b_id": str(team_b_id),
                    "match_order": int(match_order),
                    "team_a_score": max(0, int(team_a_score)),
                    "team_b_score": max(0, int(team_b_score)),
                    "match_status": clean_status,
                    "finished_at": resolved_finished_at,
                },
            )
        ).mappings().first()
        if row is None:
            raise RuntimeError(f"Failed to insert match for game_id={game_id}")
        return dict(row)

    async def delete_game_match(self, game_id: UUID, match_id: UUID) -> bool:
        result = await self._session.execute(
            text(
                """
                DELETE FROM public.game_matches
                WHERE id = :match_id AND game_id = :game_id
                """
            ),
            {"match_id": str(match_id), "game_id": str(game_id)},
        )
        return bool(getattr(result, "rowcount", 0))

    async def increment_match_score_for_team(
        self,
        game_id: UUID,
        match_id: UUID,
        team_id: UUID,
    ) -> dict[str, Any] | None:
        row = (
            await self._session.execute(
                text(
                    """
                    UPDATE public.game_matches
                    SET
                        team_a_score = CASE
                            WHEN team_a_id = CAST(:team_id AS uuid) THEN team_a_score + 1
                            ELSE team_a_score
                        END,
                        team_b_score = CASE
                            WHEN team_b_id = CAST(:team_id AS uuid) AND team_a_id <> CAST(:team_id AS uuid)
                                THEN team_b_score + 1
                            ELSE team_b_score
                        END
                    WHERE id = :match_id
                      AND game_id = :game_id
                      AND (
                          team_a_id = CAST(:team_id AS uuid)
                          OR team_b_id = CAST(:team_id AS uuid)
                      )
                    RETURNING
                        id, game_id, team_a_id, team_b_id, match_order,
                        team_a_score, team_b_score, match_status::text AS match_status, finished_at
                    """
                ),
                {
                    "match_id": str(match_id),
                    "game_id": str(game_id),
                    "team_id": str(team_id),
                },
            )
        ).mappings().first()
        return dict(row) if row is not None else None

    async def decrement_match_score_for_team(
        self,
        game_id: UUID,
        match_id: UUID,
        team_id: UUID,
    ) -> dict[str, Any] | None:
        row = (
            await self._session.execute(
                text(
                    """
                    UPDATE public.game_matches
                    SET
                        team_a_score = CASE
                            WHEN team_a_id = CAST(:team_id AS uuid) THEN GREATEST(0, team_a_score - 1)
                            ELSE team_a_score
                        END,
                        team_b_score = CASE
                            WHEN team_b_id = CAST(:team_id AS uuid) AND team_a_id <> CAST(:team_id AS uuid)
                                THEN GREATEST(0, team_b_score - 1)
                            ELSE team_b_score
                        END
                    WHERE id = :match_id
                      AND game_id = :game_id
                      AND (
                          team_a_id = CAST(:team_id AS uuid)
                          OR team_b_id = CAST(:team_id AS uuid)
                      )
                    RETURNING
                        id, game_id, team_a_id, team_b_id, match_order,
                        team_a_score, team_b_score, match_status::text AS match_status, finished_at
                    """
                ),
                {
                    "match_id": str(match_id),
                    "game_id": str(game_id),
                    "team_id": str(team_id),
                },
            )
        ).mappings().first()
        return dict(row) if row is not None else None
