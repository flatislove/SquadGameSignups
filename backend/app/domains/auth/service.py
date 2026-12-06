from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ForbiddenError, UnauthorizedError
from backend.app.core.security import (
    issue_session_token,
    verify_session_token,
    verify_telegram_init_data,
)
from backend.app.domains.auth.models import User
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.auth.schemas import SessionResponse, UserProfileResponse

SESSION_TTL_SECONDS = 60 * 60 * 24 * 7


class AuthService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = AuthRepository(session)

    async def authenticate_telegram(self, init_data: str) -> SessionResponse:
        verified = verify_telegram_init_data(init_data)
        tg_user = verified.get("user") or {}

        tg_user_id = tg_user.get("id")
        if not isinstance(tg_user_id, int):
            raise UnauthorizedError("Telegram user id is missing in initData")

        first_name = str(tg_user.get("first_name") or "Player").strip() or "Player"
        last_name_raw = tg_user.get("last_name")
        last_name = str(last_name_raw).strip() if last_name_raw else None
        username_raw = tg_user.get("username")
        username = str(username_raw).strip() if username_raw else None

        user = await self.repo.upsert_from_telegram(
            tg_user_id=tg_user_id,
            first_name=first_name,
            last_name=last_name,
            username=username,
        )

        if not user.is_active:
            raise ForbiddenError("User account is disabled")

        await self.session.commit()
        await self.session.refresh(user)

        token = issue_session_token(user.tg_user_id, ttl_seconds=SESSION_TTL_SECONDS)
        return SessionResponse(
            access_token=token,
            expires_in=SESSION_TTL_SECONDS,
            user=UserProfileResponse.model_validate(user),
        )

    async def get_current_user(self, bearer_token: str) -> User:
        tg_user_id = verify_session_token(bearer_token)
        user = await self.repo.get_by_tg_user_id(tg_user_id)
        if user is None:
            raise UnauthorizedError("User not found for session")
        if not user.is_active:
            raise ForbiddenError("User account is disabled")
        return user