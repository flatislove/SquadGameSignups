from __future__ import annotations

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


def _resolve_tg_user_id(result: Any) -> int:
    raw_id = getattr(result, "tg_user_id", result)
    if isinstance(raw_id, bool):
        raise UnauthorizedError("Invalid user identity in token")
    try:
        parsed_id = int(raw_id)
    except (TypeError, ValueError) as exc:
        raise UnauthorizedError("Invalid user identity in token") from exc
    if parsed_id <= 0:
        raise UnauthorizedError("Invalid Telegram user id")
    return parsed_id


async def get_current_tg_user_id(
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> int:
    token = extract_bearer_token(authorization)
    try:
        auth_service = AuthService(session)
        resolved = await auth_service.get_current_tg_user_id(token)
    except UnauthorizedError:
        raise
    except Exception as exc:
        logger.warning("Failed to resolve Telegram user id from bearer token: %s", exc)
        raise UnauthorizedError("Invalid or expired token") from exc
    return _resolve_tg_user_id(resolved)
