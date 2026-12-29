from __future__ import annotations

from decimal import Decimal, InvalidOperation
import json
from typing import Any
from uuid import UUID

from sqlalchemy import bindparam, text
from sqlalchemy.dialects.postgresql import ARRAY as PG_ARRAY
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import NotFoundError

_PRESET_RETURNING_COLUMNS = """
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

_PRESET_COLUMNS = """
    p.id,
    p.community_id,
    p.name,
    p.default_player_limit,
    p.default_entry_fee,
    p.default_start_time,
    p.default_end_time,
    p.default_venue_id,
    p.game_day_weekday,
    p.organizer_name,
    p.payment_details,
    p.settings,
    p.is_default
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


def _as_optional_decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return value if value.is_finite() else None
    try:
        parsed = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        return None
    return parsed if parsed.is_finite() else None


def _as_settings_dict(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return dict(value)
    if isinstance(value, str) and value.strip():
        try:
            parsed = json.loads(value)
            if isinstance(parsed, dict):
                return parsed
        except ValueError:
            return {}
    return {}


def _normalize_preset_row(
    row: Any,
    *,
    use_scoreboard: bool | None = None,
) -> dict[str, Any]:
    item = dict(row)
    if item.get("id") is not None:
        item["id"] = _as_uuid(item["id"])
    if item.get("community_id") is not None:
        item["community_id"] = _as_uuid(item["community_id"])
    if item.get("default_venue_id") is not None:
        item["default_venue_id"] = _as_uuid(item["default_venue_id"])

    item["default_player_limit"] = _as_optional_int(item.get("default_player_limit"))
    item["default_entry_fee"] = _as_optional_decimal(item.get("default_entry_fee"))
    weekday = _as_optional_int(item.get("game_day_weekday"))
    item["game_day_weekday"] = weekday if weekday is not None and 0 <= weekday <= 6 else None

    raw_name = item.get("name")
    item["name"] = (
        raw_name.strip()
        if isinstance(raw_name, str) and raw_name.strip()
        else "Основной пресет"
    )
    item["organizer_name"] = str(item.get("organizer_name") or "").strip()
    item["payment_details"] = str(item.get("payment_details") or "").strip()
    item["settings"] = _as_settings_dict(item.get("settings"))
    item["is_default"] = bool(item.get("is_default", False))

    if use_scoreboard is not None:
        item["use_scoreboard"] = bool(use_scoreboard)
    else:
        item["use_scoreboard"] = bool(item.get("use_scoreboard", False))
    return item


def _uuid_array_param(name: str, values: list[UUID]):
    return bindparam(name, value=values, type_=PG_ARRAY(PG_UUID(as_uuid=True)))


async def _load_scoreboard_flags(
    session: AsyncSession,
    community_ids: list[UUID],
) -> dict[UUID, bool]:
    if not community_ids:
        return {}
    stmt = text(
        """
        SELECT id, use_scoreboard
        FROM public.communities
        WHERE id = ANY(:community_ids)
        """
    ).bindparams(_uuid_array_param("community_ids", community_ids))
    rows = (await session.execute(stmt)).mappings().all()
    return {
        _as_uuid(row["id"]): bool(row.get("use_scoreboard", False))
        for row in rows
    }


async def list_community_presets(
    session: AsyncSession,
    community_id: UUID,
) -> list[dict[str, Any]]:
    rows = (
        await session.execute(
            text(
                f"""
                SELECT
                    {_PRESET_COLUMNS},
                    COALESCE(c.use_scoreboard, false) AS use_scoreboard
                FROM public.community_game_presets p
                LEFT JOIN public.communities c ON c.id = p.community_id
                WHERE p.community_id = :community_id
                ORDER BY p.is_default DESC, p.name ASC, p.id ASC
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
                    SELECT
                        {_PRESET_COLUMNS},
                        COALESCE(c.use_scoreboard, false) AS use_scoreboard
                    FROM public.community_game_presets p
                    LEFT JOIN public.communities c ON c.id = p.community_id
                    WHERE p.id = :preset_id AND p.community_id = :community_id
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
                SELECT
                    {_PRESET_COLUMNS},
                    COALESCE(c.use_scoreboard, false) AS use_scoreboard
                FROM public.community_game_presets p
                LEFT JOIN public.communities c ON c.id = p.community_id
                WHERE p.community_id = :community_id
                ORDER BY p.is_default DESC, p.name ASC, p.id ASC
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

    unique_community_ids = list(dict.fromkeys(_as_uuid(cid) for cid in community_ids))
    scoreboard_by_community = await _load_scoreboard_flags(session, unique_community_ids)

    stmt = text(
        f"""
        SELECT {_PRESET_COLUMNS}
        FROM public.community_game_presets p
        WHERE p.community_id = ANY(:community_ids)
        ORDER BY p.is_default DESC, p.name ASC, p.id ASC
        """
    ).bindparams(_uuid_array_param("community_ids", unique_community_ids))
    rows = (await session.execute(stmt)).mappings().all()

    by_id: dict[UUID, dict[str, Any]] = {}
    default_by_community: dict[UUID, dict[str, Any]] = {}
    for row in rows:
        comm_uuid = _as_uuid(row["community_id"])
        item = _normalize_preset_row(
            row,
            use_scoreboard=scoreboard_by_community.get(comm_uuid, False),
        )
        preset_uuid: UUID = item["id"]
        by_id[preset_uuid] = item
        if comm_uuid not in default_by_community:
            default_by_community[comm_uuid] = item
    return by_id, default_by_community
