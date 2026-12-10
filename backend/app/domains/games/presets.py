from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import NotFoundError

_PRESET_COLUMNS = """
    id,
    community_id,
    default_player_limit,
    default_entry_fee,
    default_start_time,
    default_end_time,
    default_venue_id,
    organizer_name,
    payment_details
"""


async def resolve_community_preset(
    session: AsyncSession,
    community_id: UUID,
    preset_id: UUID | None = None,
    *,
    raise_if_missing: bool = False,
) -> dict[str, Any] | None:
    if preset_id is not None:
        row = (
            await session.execute(
                text(
                    f"""
                    SELECT {_PRESET_COLUMNS}
                    FROM public.community_game_presets
                    WHERE id = :preset_id AND community_id = :community_id
                    LIMIT 1
                    """
                ),
                {"preset_id": preset_id, "community_id": community_id},
            )
        ).mappings().first()
        if row is not None:
            return dict(row)
        if raise_if_missing:
            raise NotFoundError("Game preset not found")

    row = (
        await session.execute(
            text(
                f"""
                SELECT {_PRESET_COLUMNS}
                FROM public.community_game_presets
                WHERE community_id = :community_id
                ORDER BY is_default DESC, created_at ASC
                LIMIT 1
                """
            ),
            {"community_id": community_id},
        )
    ).mappings().first()
    return dict(row) if row is not None else None


async def load_presets_by_community(
    session: AsyncSession,
    community_ids: list[UUID],
) -> tuple[dict[UUID, dict[str, Any]], dict[UUID, dict[str, Any]]]:
    if not community_ids:
        return {}, {}

    rows = (
        await session.execute(
            text(
                f"""
                SELECT
                    {_PRESET_COLUMNS},
                    is_default,
                    created_at
                FROM public.community_game_presets
                WHERE community_id = ANY(:community_ids)
                ORDER BY is_default DESC, created_at ASC
                """
            ),
            {"community_ids": community_ids},
        )
    ).mappings().all()

    by_id: dict[UUID, dict[str, Any]] = {}
    default_by_community: dict[UUID, dict[str, Any]] = {}
    for row in rows:
        item = dict(row)
        raw_id = item["id"]
        raw_comm_id = item["community_id"]
        preset_uuid = raw_id if isinstance(raw_id, UUID) else UUID(str(raw_id))
        comm_uuid = raw_comm_id if isinstance(raw_comm_id, UUID) else UUID(str(raw_comm_id))
        by_id[preset_uuid] = item
        if comm_uuid not in default_by_community:
            default_by_community[comm_uuid] = item
    return by_id, default_by_community
