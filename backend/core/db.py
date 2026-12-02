from __future__ import annotations

import asyncio
import os
from typing import Any, Callable, TypeVar

from supabase import Client, create_client

from backend.core.config import settings

T = TypeVar("T")
_client: Client | None = None


def get_db() -> Client:
    global _client
    if _client is None:
        supabase_url = (
            getattr(settings, "SUPABASE_URL", None)
            or os.getenv("SUPABASE_URL")
            or ""
        ).strip()
        supabase_key = (
            getattr(settings, "SUPABASE_SERVICE_KEY", None)
            or getattr(settings, "SUPABASE_KEY", None)
            or os.getenv("SUPABASE_SERVICE_KEY")
            or os.getenv("SUPABASE_KEY")
            or ""
        ).strip()

        _client = create_client(supabase_url, supabase_key)
    return _client


async def db_exec(fn: Callable[[], T]) -> T:
    return await asyncio.to_thread(fn)


def parse_int_or_none(raw: Any) -> int | None:
    if raw is None or isinstance(raw, bool):
        return None
    try:
        return int(str(raw).strip())
    except (TypeError, ValueError):
        return None


def safe_str(raw: Any) -> str | None:
    if raw is None:
        return None
    val = str(raw).strip()
    return val if val else None