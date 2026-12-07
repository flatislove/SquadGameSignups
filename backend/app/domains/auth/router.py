from __future__ import annotations

from uuid import NAMESPACE_DNS, uuid5

from fastapi import APIRouter, Header

from backend.app.core.errors import UnauthorizedError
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


async def get_current_tg_user_id(
    authorization: str | None = Header(default=None),
) -> int:
    token = _extract_bearer_token(authorization)
    return await AuthService().get_current_tg_user_id(token)


@router.post("/telegram", response_model=SessionResponse)
async def auth_telegram(payload: TelegramAuthRequest) -> SessionResponse:
    return await AuthService().authenticate_telegram(payload.init_data)


@router.get("/me", response_model=UserProfileResponse)
async def auth_me(
    authorization: str | None = Header(default=None),
) -> UserProfileResponse:
    token = _extract_bearer_token(authorization)
    tg_user_id = await AuthService().get_current_tg_user_id(token)
    return UserProfileResponse(
        id=uuid5(NAMESPACE_DNS, f"tg-user:{tg_user_id}"),
        tg_user_id=tg_user_id,
        username=None,
        first_name="Player",
        last_name=None,
        is_active=True,
        trueskill_mu=25.0,
        trueskill_sigma=8.333,
        games_played=0,
    )