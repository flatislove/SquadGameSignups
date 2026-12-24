from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.scoreboard.models import Scoreboard

_TRUTHY_VALUES = frozenset({"1", "true", "yes", "on"})
_FALSY_VALUES = frozenset({"0", "false", "no", "off"})


def _parse_optional_bool(raw: object) -> bool | None:
    if raw is None:
        return None
    if isinstance(raw, bool):
        return raw
    cleaned = str(raw).strip().lower()
    if cleaned in _TRUTHY_VALUES:
        return True
    if cleaned in _FALSY_VALUES:
        return False
    return None


class ScoreboardRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, scoreboard_id: UUID) -> Scoreboard | None:
        stmt = select(Scoreboard).where(Scoreboard.id == scoreboard_id).limit(1)
        result = await self._session.execute(stmt)
        return result.scalars().first()

    async def get_for_game(self, game_id: UUID) -> Scoreboard | None:
        stmt = (
            select(Scoreboard)
            .where(Scoreboard.active_game_id == game_id)
            .order_by(Scoreboard.last_seen_at.desc().nullslast(), Scoreboard.updated_at.desc())
            .limit(1)
        )
        result = await self._session.execute(stmt)
        return result.scalars().first()

    async def get_for_community(self, community_id: UUID) -> Scoreboard | None:
        stmt = (
            select(Scoreboard)
            .where(Scoreboard.community_id == community_id)
            .order_by(
                Scoreboard.active_game_id.is_not(None).desc(),
                Scoreboard.last_seen_at.desc().nullslast(),
                Scoreboard.updated_at.desc(),
            )
            .limit(1)
        )
        result = await self._session.execute(stmt)
        return result.scalars().first()

    async def get_preset_use_scoreboard(
        self,
        *,
        game_id: UUID | None = None,
        community_id: UUID | None = None,
    ) -> bool | None:
        if game_id is not None:
            stmt = text(
                """
                SELECT
                    p.settings -> 'use_scoreboard' AS settings_flag,
                    to_jsonb(p) -> 'use_scoreboard' AS column_flag
                FROM public.games g
                LEFT JOIN public.community_game_presets p ON p.id = g.preset_id
                WHERE g.id = :game_id
                LIMIT 1
                """
            )
            row = (await self._session.execute(stmt, {"game_id": str(game_id)})).mappings().first()
            if row:
                for key in ("settings_flag", "column_flag"):
                    parsed = _parse_optional_bool(row.get(key))
                    if parsed is not None:
                        return parsed

        if community_id is not None:
            stmt = text(
                """
                SELECT
                    p.settings -> 'use_scoreboard' AS settings_flag,
                    to_jsonb(p) -> 'use_scoreboard' AS column_flag
                FROM public.community_game_presets p
                WHERE p.community_id = :community_id
                ORDER BY p.is_default DESC, p.updated_at DESC
                LIMIT 1
                """
            )
            row = (
                await self._session.execute(stmt, {"community_id": str(community_id)})
            ).mappings().first()
            if row:
                for key in ("settings_flag", "column_flag"):
                    parsed = _parse_optional_bool(row.get(key))
                    if parsed is not None:
                        return parsed

        return None

    async def touch_sync(self, scoreboard_id: UUID, *, bump_version: bool = True) -> None:
        now = datetime.now(timezone.utc)
        values: dict[str, object] = {
            "last_seen_at": now,
            "updated_at": now,
        }
        if bump_version:
            values["version"] = Scoreboard.version + 1
        stmt = (
            update(Scoreboard)
            .where(Scoreboard.id == scoreboard_id)
            .values(**values)
        )
        await self._session.execute(stmt)
