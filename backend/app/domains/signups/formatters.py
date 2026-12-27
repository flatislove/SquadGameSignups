from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import html
from typing import Any


def parse_decimal_or_default(value: Any, default: Decimal) -> Decimal:
    if value is None:
        return default
    if isinstance(value, Decimal):
        return value if value.is_finite() else default
    try:
        parsed = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        return default
    return parsed if parsed.is_finite() else default


def parse_int_or_default(value: Any, default: int) -> int:
    if value is None:
        return default
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return parsed if parsed > 0 else default


def format_user_mention(
    *,
    tg_user_id: int | None,
    username: str | None,
    display_name: str | None,
) -> str:
    clean_username = (username or "").strip().lstrip("@")
    if clean_username:
        return f"@{clean_username}"
    safe_name = html.escape((display_name or "").strip() or f"tg_{tg_user_id or ''}")
    if tg_user_id:
        return f'<a href="tg://user?id={tg_user_id}">{safe_name}</a>'
    return safe_name


def game_start_utc(game: Any) -> datetime | None:
    game_date = getattr(game, "game_date", None)
    start_time = getattr(game, "start_time", None)
    if game_date is None or start_time is None:
        return None
    dt = datetime.combine(game_date, start_time)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)
