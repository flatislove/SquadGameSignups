from __future__ import annotations

from fastapi import APIRouter, Depends, Header
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import UnauthorizedError
from backend.app.db.session import get_db_session
from backend.app.domains.auth.models import User
from backend.app.domains.auth.schemas import (
    SessionResponse,
    TelegramAuthRequest,
    UserProfileResponse,
)
from backend.app.domains.auth.service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise UnauthorizedError("Missing Authorization header")
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise UnauthorizedError("Invalid Authorization header format")
    return parts[1].strip()


async def get_current_user(
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> User:
    token = _extract_bearer_token(authorization)
    service = AuthService(session)
    return await service.get_current_user(token)


@router.post("/telegram", response_model=SessionResponse)
async def auth_telegram(
    payload: TelegramAuthRequest,
    session: AsyncSession = Depends(get_db_session),
) -> SessionResponse:
    service = AuthService(session)
    return await service.authenticate_telegram(payload.init_data)


@router.get("/me", response_model=UserProfileResponse)
async def auth_me(current_user: User = Depends(get_current_user)) -> UserProfileResponse:
    return UserProfileResponse.model_validate(current_user)