from __future__ import annotations

from uuid import NAMESPACE_DNS, uuid5

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import UnauthorizedError
from backend.app.core.security import (
    issue_session_token,
    verify_session_token,
    verify_telegram_init_data,
)
from backend.app.domains.auth.schemas import SessionResponse, UserProfileResponse

SESSION_TTL_SECONDS = 60 * 60 * 24 * 7


class AuthService:
    def __init__(self, session: AsyncSession | None = None) -> None:
        self.session = session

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

        user_id = uuid5(NAMESPACE_DNS, f"tg-user:{tg_user_id}")

        token = issue_session_token(tg_user_id, ttl_seconds=SESSION_TTL_SECONDS)
        profile = UserProfileResponse(
            id=user_id,
            tg_user_id=tg_user_id,
            username=username,
            first_name=first_name,
            last_name=last_name,
            is_active=True,
            trueskill_mu=25.0,
            trueskill_sigma=8.333,
            games_played=0,
        )
        return SessionResponse(
            access_token=token,
            expires_in=SESSION_TTL_SECONDS,
            user=profile,
        )

    async def get_current_tg_user_id(self, bearer_token: str) -> int:
        return verify_session_token(bearer_token)