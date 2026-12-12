from __future__ import annotations

import json
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import NotFoundError

_PRESET_COLUMNS = """
    id,
    community_id,
    name,
    default_player_limit,
    default_entry_fee,
    default_start_time,
    default_end_time,
    default_venue_id,
    game_day_weekday,
    organizer_name,
    payment_details,
    settings,
    is_default
"""


def _as_uuid(value: Any) -> UUID:
    return value if isinstance(value, UUID) else UUID(str(value).strip())


def _as_optional_int(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _parse_settings(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return dict(raw)
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return parsed
        except (ValueError, TypeError):
            return {}
    return {}


def _normalize_preset_row(row: Any) -> dict[str, Any]:
    item = dict(row)
    if item.get("id") is not None:
        item["id"] = _as_uuid(item["id"])
    if item.get("community_id") is not None:
        item["community_id"] = _as_uuid(item["community_id"])
    if item.get("default_venue_id") is not None:
        item["default_venue_id"] = _as_uuid(item["default_venue_id"])

    item["default_player_limit"] = _as_optional_int(item.get("default_player_limit"))
    weekday = _as_optional_int(item.get("game_day_weekday"))
    item["game_day_weekday"] = weekday if weekday is not None and 0 <= weekday <= 6 else None

    raw_name = item.get("name")
    item["name"] = raw_name.strip() if isinstance(raw_name, str) and raw_name.strip() else "Основной пресет"
    item["organizer_name"] = str(item.get("organizer_name") or "").strip()
    item["payment_details"] = str(item.get("payment_details") or "").strip()
    item["is_default"] = bool(item.get("is_default", False))

    settings = _parse_settings(item.get("settings"))
    item["settings"] = settings
    item["use_scoreboard"] = bool(settings.get("use_scoreboard", False))
    return item


async def list_community_presets(
    session: AsyncSession,
    community_id: UUID,
) -> list[dict[str, Any]]:
    rows = (
        await session.execute(
            text(
                f"""
                SELECT {_PRESET_COLUMNS}
                FROM public.community_game_presets
                WHERE community_id = :community_id
                ORDER BY is_default DESC, name ASC, id ASC
                """
            ),
            {"community_id": community_id},
        )
    ).mappings().all()
    return [_normalize_preset_row(row) for row in rows]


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
            return _normalize_preset_row(row)
        if raise_if_missing:
            raise NotFoundError("Game preset not found")
        return None

    row = (
        await session.execute(
            text(
                f"""
                SELECT {_PRESET_COLUMNS}
                FROM public.community_game_presets
                WHERE community_id = :community_id
                ORDER BY is_default DESC, name ASC, id ASC
                LIMIT 1
                """
            ),
            {"community_id": community_id},
        )
    ).mappings().first()
    if row is not None:
        return _normalize_preset_row(row)
    if raise_if_missing:
        raise NotFoundError("Default game preset not found")
    return None


async def load_presets_by_community(
    session: AsyncSession,
    community_ids: list[UUID],
) -> tuple[dict[UUID, dict[str, Any]], dict[UUID, dict[str, Any]]]:
    if not community_ids:
        return {}, {}

    unique_community_ids = list(dict.fromkeys(community_ids))
    rows = (
        await session.execute(
            text(
                f"""
                SELECT {_PRESET_COLUMNS}
                FROM public.community_game_presets
                WHERE community_id = ANY(:community_ids)
                ORDER BY is_default DESC, name ASC, id ASC
                """
            ),
            {"community_ids": unique_community_ids},
        )
    ).mappings().all()

    by_id: dict[UUID, dict[str, Any]] = {}
    default_by_community: dict[UUID, dict[str, Any]] = {}
    for row in rows:
        item = _normalize_preset_row(row)
        preset_uuid: UUID = item["id"]
        comm_uuid: UUID = item["community_id"]
        by_id[preset_uuid] = item
        if comm_uuid not in default_by_community:
            default_by_community[comm_uuid] = item
    return by_id, default_by_community
