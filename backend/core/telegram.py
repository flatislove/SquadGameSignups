from __future__ import annotations

import time
from typing import Any

import httpx

from backend.core.config import settings

_role_cache: dict[tuple[int, int], tuple[float, dict[str, Any]]] = {}


def map_tg_status_to_role(status: str | None) -> str:
    normalized = (status or "").strip().lower()
    if normalized == "creator":
        return "owner"
    if normalized == "administrator":
        return "admin"
    if normalized in {"member", "restricted"}:
        return "member"
    if normalized in {"left", "kicked"}:
        return "guest"
    return "member"


async def get_group_member_role(chat_id: int, user_id: int) -> dict[str, Any]:
    cache_key = (int(chat_id), int(user_id))
    now = time.monotonic()

    cached = _role_cache.get(cache_key)
    if cached and cached[0] > now:
        return cached[1]

    token = settings.TELEGRAM_BOT_TOKEN
    if not token:
        return {
            "chat_id": int(chat_id),
            "user_id": int(user_id),
            "status": None,
            "role": "member",
            "custom_title": None,
        }

    url = f"https://api.telegram.org/bot{token}/getChatMember"
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.post(url, json={"chat_id": int(chat_id), "user_id": int(user_id)})
        resp.raise_for_status()
        payload = resp.json()

    if not payload.get("ok"):
        raise RuntimeError(f"Telegram getChatMember error: {payload.get('description')}")

    result = payload.get("result") or {}
    tg_status = result.get("status")

    info = {
        "chat_id": int(chat_id),
        "user_id": int(user_id),
        "status": tg_status,
        "role": map_tg_status_to_role(tg_status),
        "custom_title": result.get("custom_title"),
    }

    _role_cache[cache_key] = (now + settings.TELEGRAM_ROLE_CACHE_TTL_SECONDS, info)
    return info