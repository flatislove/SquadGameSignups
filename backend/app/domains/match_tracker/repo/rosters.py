from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)


class RostersRepoMixin:
    _session: AsyncSession

    async def has_game_teams(self, game_id: UUID) -> bool:
        row = (
            await self._session.execute(
                text("SELECT id FROM public.game_teams WHERE game_id = :game_id LIMIT 1"),
                {"game_id": str(game_id)},
            )
        ).first()
        return row is not None

    async def insert_game_team_if_absent(self, game_id: UUID, name: str) -> None:
        clean_name = name.strip()
        if not clean_name:
            return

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
                {"game_id": str(game_id), "name": clean_name},
            )
        ).first()
        if existing is not None:
            return

        await self._session.execute(
            text(
                """
                INSERT INTO public.game_teams (game_id, name)
                VALUES (:game_id, :name)
                """
            ),
            {"game_id": str(game_id), "name": clean_name},
        )

    async def list_game_teams(self, game_id: UUID) -> list[dict[str, Any]]:
        rows = (
            await self._session.execute(
                text(
                    """
                    SELECT id, game_id, name
                    FROM public.game_teams
                    WHERE game_id = :game_id
                    ORDER BY created_at ASC, name ASC, id ASC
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
                    ORDER BY created_at ASC, id ASC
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
        clean_name = name.strip()
        if not clean_name:
            return None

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
                    "name": clean_name,
                },
            )
        ).mappings().first()
        return dict(row) if row is not None else None

    async def upsert_game_team_by_name(self, game_id: UUID, name: str) -> dict[str, Any]:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("Team name must not be empty")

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
                {"game_id": str(game_id), "name": clean_name},
            )
        ).mappings().first()
        if existing is not None:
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
                {"game_id": str(game_id), "name": clean_name},
            )
        ).mappings().first()
        if row is not None:
            return dict(row)

        raise RuntimeError(f"Failed to upsert game team '{clean_name}' for game_id={game_id}")

    async def delete_team_lineups(self, game_id: UUID, team_id: UUID) -> None:
        await self._session.execute(
            text(
                """
                DELETE FROM public.game_lineups
                WHERE game_id = :game_id AND team_id = :team_id
                """
            ),
            {"game_id": str(game_id), "team_id": str(team_id)},
        )

    async def delete_game_team(self, game_id: UUID, team_id: UUID) -> bool:
        await self.delete_team_lineups(game_id, team_id)
        result = await self._session.execute(
            text(
                """
                DELETE FROM public.game_teams
                WHERE id = :team_id AND game_id = :game_id
                """
            ),
            {"team_id": str(team_id), "game_id": str(game_id)},
        )
        return bool(getattr(result, "rowcount", 0))

    async def upsert_game_lineup(self, game_id: UUID, team_id: UUID, player_id: UUID) -> None:
        await self._session.execute(
            text(
                """
                DELETE FROM public.game_lineups
                WHERE game_id = :game_id AND player_id = :player_id
                """
            ),
            {"game_id": str(game_id), "player_id": str(player_id)},
        )

        await self._session.execute(
            text(
                """
                INSERT INTO public.game_lineups (game_id, team_id, player_id)
                VALUES (:game_id, :team_id, :player_id)
                """
            ),
            {
                "game_id": str(game_id),
                "team_id": str(team_id),
                "player_id": str(player_id),
            },
        )
