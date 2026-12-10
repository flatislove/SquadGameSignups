from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Request
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import extract_bearer_token, get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.auth.schemas import (
    ApplyCommunityRequest,
    SessionResponse,
    TelegramAuthRequest,
    UserProfileResponse,
)
from backend.app.domains.auth.service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/telegram", response_model=SessionResponse)
async def auth_telegram(payload: TelegramAuthRequest) -> SessionResponse:
    return await AuthService().authenticate_telegram(payload.init_data)


@router.get("/me", response_model=UserProfileResponse)
async def auth_me(
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> UserProfileResponse:
    return await AuthService(session=session).get_me(tg_user_id)


@router.post("/apply", response_model=UserProfileResponse)
async def auth_apply_community(
    payload: ApplyCommunityRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> UserProfileResponse:
    token = extract_bearer_token(authorization)
    bot = getattr(request.app.state, "bot", None)
    return await AuthService(session=session, bot=bot).apply_community(
        bearer_token=token,
        community_id=payload.community_id,
        init_data=payload.init_data,
        bot=bot,
    )
