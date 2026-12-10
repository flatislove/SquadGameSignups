from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

from backend.app.core.config import settings


def _normalize_zone(tz: ZoneInfo | str | None, fallback: ZoneInfo) -> ZoneInfo:
    if isinstance(tz, ZoneInfo):
        return tz
    if isinstance(tz, str) and tz.strip():
        return ZoneInfo(tz.strip())
    return fallback


def _ensure_utc(dt: datetime) -> datetime:
    if not isinstance(dt, datetime):
        raise TypeError(f"Expected datetime, got {type(dt).__name__}")
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def app_now(tz: ZoneInfo | str | None = None) -> datetime:
    target_tz = _normalize_zone(tz, settings.app_zone)
    return utc_now().astimezone(target_tz)


def to_app_tz(dt: datetime, tz: ZoneInfo | str | None = None) -> datetime:
    target_tz = _normalize_zone(tz, settings.app_zone)
    return _ensure_utc(dt).astimezone(target_tz)


def to_receipt_tz(dt: datetime, tz: ZoneInfo | str | None = None) -> datetime:
    target_tz = _normalize_zone(tz, settings.receipt_zone)
    return _ensure_utc(dt).astimezone(target_tz)


def to_iso_utc(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return _ensure_utc(dt).isoformat()
