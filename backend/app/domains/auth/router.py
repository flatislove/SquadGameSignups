from __future__ import annotations

from uuid import NAMESPACE_DNS, UUID, uuid5

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import UnauthorizedError
from backend.app.core.security import verify_telegram_init_data
from backend.app.db.session import get_db_session
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.auth.schemas import (
    SessionResponse,
    TelegramAuthRequest,
    UserProfileResponse,
)
from backend.app.domains.auth.service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


class ApplyCommunityRequest(BaseModel):
    community_id: UUID
    init_data: str | None = None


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
    session: AsyncSession = Depends(get_db_session),
) -> UserProfileResponse:
    token = _extract_bearer_token(authorization)
    tg_user_id = await AuthService().get_current_tg_user_id(token)
    repo = AuthRepository(session)
    user = await repo.get_by_tg_user_id(tg_user_id)
    if user is not None:
        return UserProfileResponse.model_validate(user)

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


@router.post("/apply", response_model=UserProfileResponse)
async def auth_apply_community(
    payload: ApplyCommunityRequest,
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> UserProfileResponse:
    token = _extract_bearer_token(authorization)
    tg_user_id = await AuthService().get_current_tg_user_id(token)

    first_name = "Player"
    last_name: str | None = None
    username: str | None = None

    if payload.init_data:
        verified = verify_telegram_init_data(payload.init_data)
        tg_user = verified.get("user") or {}
        if tg_user.get("id") == tg_user_id:
            first_name = str(tg_user.get("first_name") or "Player").strip() or "Player"
            last_name_raw = tg_user.get("last_name")
            last_name = str(last_name_raw).strip() if last_name_raw else None
            username_raw = tg_user.get("username")
            username = str(username_raw).strip() if username_raw else None

    repo = AuthRepository(session)
    user = await repo.upsert_from_telegram(
        tg_user_id=tg_user_id,
        first_name=first_name,
        last_name=last_name,
        username=username,
    )
    await session.commit()
    return UserProfileResponse.model_validate(user)