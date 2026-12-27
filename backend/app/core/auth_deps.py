from __future__ import annotations

import inspect
import logging
from typing import Any

from fastapi import Depends, Header
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import UnauthorizedError
from backend.app.db.session import get_db_session
from backend.app.domains.auth.service import AuthService

logger = logging.getLogger(__name__)


def _normalize_authorization_header(authorization: str | None) -> str:
    if not authorization:
        raise UnauthorizedError("Missing Authorization header")
    return " ".join(authorization.strip().split())


def extract_bearer_token(authorization: str | None) -> str:
    normalized = _normalize_authorization_header(authorization)
    parts = normalized.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise UnauthorizedError("Invalid Authorization header format")
    token = parts[1].strip()
    if not token:
        raise UnauthorizedError("Invalid Authorization header format")
    return token


def _extract_tg_user_id(source: Any) -> int | None:
    if isinstance(source, dict):
        raw_id = source.get("tg_user_id", source.get("telegram_id"))
    else:
        raw_id = getattr(
            source,
            "tg_user_id",
            getattr(source, "telegram_id", source),
        )
    if raw_id is None or isinstance(raw_id, bool):
        return None
    try:
        parsed_id = int(raw_id)
    except (TypeError, ValueError):
        return None
    return parsed_id if parsed_id > 0 else None


def _resolve_tg_user_id(result: Any) -> int:
    parsed_id = _extract_tg_user_id(result)
    if parsed_id is None:
        raise UnauthorizedError("Invalid Telegram user id")
    return parsed_id


async def _await_if_needed(value: Any) -> Any:
    if inspect.isawaitable(value):
        return await value
    return value


async def get_current_tg_user_id(
    authorization: str | None = Header(default=None),
    x_telegram_init_data: str | None = Header(default=None, alias="X-Telegram-Init-Data"),
    session: AsyncSession = Depends(get_db_session),
) -> int:
    auth_service = AuthService(session)

    if authorization:
        token = extract_bearer_token(authorization)
        try:
            resolved = await _await_if_needed(auth_service.get_current_tg_user_id(token))
        except UnauthorizedError:
            raise
        except Exception as exc:
            logger.warning("Failed to resolve Telegram user id from bearer token: %s", exc)
            raise UnauthorizedError("Invalid or expired token") from exc
        return _resolve_tg_user_id(resolved)

    init_data = (x_telegram_init_data or "").strip()
    if init_data:
        verify_fn = getattr(auth_service, "authenticate_init_data", None) or getattr(
            auth_service, "verify_telegram_init_data", None
        )
        if not callable(verify_fn):
            raise UnauthorizedError("Telegram initData verification is unavailable")
        try:
            resolved = await _await_if_needed(verify_fn(init_data))
        except UnauthorizedError:
            raise
        except Exception as exc:
            logger.warning("Failed to resolve Telegram user id from initData: %s", exc)
            raise UnauthorizedError("Invalid Telegram initData") from exc
        return _resolve_tg_user_id(resolved)

    raise UnauthorizedError("Missing Authorization header or X-Telegram-Init-Data")
