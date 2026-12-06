from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from backend.app.core.config import settings


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def app_now(tz: ZoneInfo | None = None) -> datetime:
    return utc_now().astimezone(tz or settings.app_zone)


def to_app_tz(dt: datetime, tz: ZoneInfo | None = None) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(tz or settings.app_zone)


def to_receipt_tz(dt: datetime) -> datetime:
    return to_app_tz(dt, settings.receipt_zone)