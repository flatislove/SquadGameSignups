from __future__ import annotations

import asyncio
from typing import Any, Callable, TypeVar

from supabase import Client, create_client

from backend.core.config import settings

T = TypeVar("T")
_client: Client | None = None


def get_db() -> Client:
    global _client
    if _client is None:
        _client = create_client(settings.SUPABASE_URL, settings.SUPABASE_KEY)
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