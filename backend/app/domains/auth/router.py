from __future__ import annotations

from typing import Any
from uuid import UUID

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


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


@router.post("/telegram", response_model=SessionResponse)
async def auth_telegram(
    payload: TelegramAuthRequest,
    request: Request,
    session: AsyncSession | None = Depends(get_db_session),
) -> SessionResponse:
    service = AuthService(session=session, bot=_get_bot(request))
    return await service.authenticate_telegram(payload.init_data)


@router.get("/me", response_model=UserProfileResponse)
async def auth_me(
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> UserProfileResponse:
    service = AuthService(session=session, bot=_get_bot(request))
    return await service.get_me(tg_user_id)


@router.post("/apply", response_model=UserProfileResponse)
async def auth_apply_community(
    payload: ApplyCommunityRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> UserProfileResponse:
    token = extract_bearer_token(authorization)
    bot = _get_bot(request)
    service = AuthService(session=session, bot=bot)
    community_id: UUID = payload.community_id
    return await service.apply_community(
        bearer_token=token,
        community_id=community_id,
        init_data=payload.init_data,
        bot=bot,
    )
