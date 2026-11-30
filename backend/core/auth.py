import hashlib
import hmac
import json
import logging
import time
from typing import Any
from urllib.parse import parse_qsl

from fastapi import Depends, Header, HTTPException, status

from backend.core.config import settings

logger = logging.getLogger(__name__)

# TTL cache for chat member admin status: {(chat_id, user_id): (is_admin, expires_at)}
_admin_cache: dict[tuple[int, int], tuple[bool, float]] = {}
_ADMIN_CACHE_MAX_SIZE = 2048

ADMIN_CACHE_TTL_SECONDS = max(1, int(settings.ADMIN_CACHE_TTL_SECONDS))
NEGATIVE_ADMIN_CACHE_TTL_SECONDS = max(5, ADMIN_CACHE_TTL_SECONDS // 4)
INIT_DATA_MAX_AGE_SECONDS = max(60, int(settings.INIT_DATA_MAX_AGE_SECONDS))


def clear_admin_cache() -> None:
    """Clears cached chat administrator statuses."""
    _admin_cache.clear()


def is_superuser(user_id: int | None) -> bool:
    """Checks if the user is a superuser based on config."""
    if user_id is None:
        return False
    try:
        return int(user_id) in settings.superuser_ids
    except (TypeError, ValueError):
        return False


def verify_telegram_init_data(init_data: str) -> dict[str, Any]:
    """
    Validates Telegram WebApp initData according to Telegram official docs:
    https://core.telegram.org/bots/webapps#validating-data-received-via-the-web-app
    """
    if not init_data or not init_data.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Telegram initData header",
        )

    bot_token = str(getattr(settings, "BOT_TOKEN", "") or "")
    if not bot_token:
        logger.error("BOT_TOKEN is not configured; cannot verify initData")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Bot token is not configured",
        )

    try:
        parsed = dict(parse_qsl(init_data, keep_blank_values=True))
        received_hash = parsed.pop("hash", None)
        if not received_hash:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid initData: missing hash",
            )

        now_ts = time.time()
        auth_date_raw = parsed.get("auth_date")
        if not auth_date_raw:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid initData: missing auth_date",
            )

        auth_date = int(auth_date_raw)
        if auth_date > now_ts + 60:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid initData: future auth_date",
            )
        if now_ts - auth_date > INIT_DATA_MAX_AGE_SECONDS:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="initData expired",
            )

        data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))

        secret_key = hmac.new(
            key=b"WebAppData",
            msg=bot_token.encode("utf-8"),
            digestmod=hashlib.sha256,
        ).digest()

        calculated_hash = hmac.new(
            key=secret_key,
            msg=data_check_string.encode("utf-8"),
            digestmod=hashlib.sha256,
        ).hexdigest()

        if not hmac.compare_digest(calculated_hash, received_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="initData signature verification failed",
            )

        user_str = parsed.get("user")
        if not user_str:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="initData missing user object",
            )

        user_data = json.loads(user_str)
        if not isinstance(user_data, dict) or user_data.get("id") is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid user object in initData",
            )

        user_data["id"] = int(user_data["id"])
        return user_data

    except HTTPException:
        raise
    except Exception as e:
        logger.warning("Error validating initData: %s", type(e).__name__)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid initData format",
        )


async def get_current_user(
    x_telegram_init_data: str | None = Header(default=None, alias="X-Telegram-Init-Data"),
) -> dict[str, Any]:
    """FastAPI dependency to extract and validate current user from X-Telegram-Init-Data."""
    if not x_telegram_init_data:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="X-Telegram-Init-Data header is required",
        )
    return verify_telegram_init_data(x_telegram_init_data)


def _prune_admin_cache(now: float) -> None:
    """Removes expired entries and caps cache size."""
    expired_keys = [
        key for key, (_, expires_at) in _admin_cache.items() if now >= expires_at
    ]
    for key in expired_keys:
        _admin_cache.pop(key, None)

    if len(_admin_cache) >= _ADMIN_CACHE_MAX_SIZE:
        oldest_keys = sorted(
            _admin_cache.keys(), key=lambda k: _admin_cache[k][1]
        )[: len(_admin_cache) - _ADMIN_CACHE_MAX_SIZE + 1]
        for key in oldest_keys:
            _admin_cache.pop(key, None)


def _set_admin_cache(cache_key: tuple[int, int], is_admin: bool, now: float) -> None:
    ttl = ADMIN_CACHE_TTL_SECONDS if is_admin else NEGATIVE_ADMIN_CACHE_TTL_SECONDS
    _prune_admin_cache(now)
    _admin_cache[cache_key] = (is_admin, now + ttl)


async def verify_chat_admin(bot: Any, chat_id: int, user_id: int) -> bool:
    """Checks if user is administrator or creator in the given chat, with TTL cache."""
    if is_superuser(user_id):
        return True

    if bot is None:
        logger.warning("verify_chat_admin called with bot=None for chat %s", chat_id)
        return False

    cache_key = (int(chat_id), int(user_id))
    now = time.monotonic()

    cached = _admin_cache.get(cache_key)
    if cached is not None:
        is_admin, expires_at = cached
        if now < expires_at:
            return is_admin

    try:
        member = await bot.get_chat_member(chat_id=int(chat_id), user_id=int(user_id))
        member_status = getattr(member, "status", None)
        is_admin = member_status in ("creator", "administrator")
        _set_admin_cache(cache_key, is_admin, now)
        return is_admin
    except Exception as e:
        logger.error(
            "Failed to check chat member status for user %s in chat %s: %s",
            user_id,
            chat_id,
            e,
        )
        return False


async def require_chat_admin(
    bot: Any,
    chat_id: int,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Ensures the authenticated Telegram user is an admin/creator in chat_id."""
    user_id = int(current_user["id"])
    if not await verify_chat_admin(bot=bot, chat_id=chat_id, user_id=user_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator or organizer permissions required for this chat",
        )
    return current_user