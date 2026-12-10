from __future__ import annotations

from fastapi import Header

from backend.app.core.errors import UnauthorizedError
from backend.app.domains.auth.service import AuthService


def extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise UnauthorizedError("Missing Authorization header")
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise UnauthorizedError("Invalid Authorization header format")
    return parts[1].strip()


async def get_current_tg_user_id(
    authorization: str | None = Header(default=None),
) -> int:
    token = extract_bearer_token(authorization)
    return await AuthService().get_current_tg_user_id(token)
