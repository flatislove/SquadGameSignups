from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ForbiddenError, NotFoundError, UnauthorizedError
from backend.app.core.security import (
    issue_session_token,
    verify_session_token,
    verify_telegram_init_data,
)
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.auth.schemas import SessionResponse, UserProfileResponse
from backend.app.domains.communities.telegram_roles import (
    TelegramGroupRole,
    resolve_telegram_group_role,
)

SESSION_TTL_SECONDS = 60 * 60 * 24 * 7


def _format_player_display_name(
    *,
    first_name: str,
    username: str | None,
    tg_user_id: int,
) -> str:
    if first_name and first_name.strip():
        return first_name.strip()
    if username and username.strip():
        return username.strip()
    return f"Player {tg_user_id}"


class AuthService:
    def __init__(
        self,
        session: AsyncSession | None = None,
        bot: Any | None = None,
    ) -> None:
        self.session = session
        self.bot = bot

    def _require_repo(self) -> AuthRepository:
        if self.session is None:
            raise RuntimeError("Database session is required for this operation")
        return AuthRepository(self.session)

    async def authenticate_telegram(self, init_data: str) -> SessionResponse:
        verified = verify_telegram_init_data(init_data)
        tg_user = verified.get("user") or {}

        tg_user_id = tg_user.get("id")
        if not isinstance(tg_user_id, int):
            raise UnauthorizedError("Telegram user id is missing in initData")

        first_name = str(tg_user.get("first_name") or "Player").strip() or "Player"
        username_raw = tg_user.get("username")
        username = str(username_raw).strip() if username_raw else None

        user_id = uuid4()

        token = issue_session_token(tg_user_id, ttl_seconds=SESSION_TTL_SECONDS)
        profile = UserProfileResponse(
            id=user_id,
            tg_user_id=tg_user_id,
            username=username,
            first_name=first_name,
        )
        return SessionResponse(
            access_token=token,
            expires_in=SESSION_TTL_SECONDS,
            user=profile,
        )

    async def get_current_tg_user_id(self, bearer_token: str) -> int:
        return verify_session_token(bearer_token)

    async def get_me(self, tg_user_id: int) -> UserProfileResponse:
        repo = self._require_repo()
        user = await repo.get_by_tg_user_id(tg_user_id)
        if user is not None:
            return UserProfileResponse.model_validate(user)

        return UserProfileResponse(
            id=uuid4(),
            tg_user_id=tg_user_id,
            username=None,
            first_name="Player",
        )

    async def apply_community(
        self,
        *,
        bearer_token: str,
        community_id: UUID,
        init_data: str | None = None,
        bot: Any | None = None,
    ) -> UserProfileResponse:
        assert self.session is not None
        repo = self._require_repo()

        tg_user_id = verify_session_token(bearer_token)

        community = await repo.get_active_community_by_id(community_id)
        if community is None:
            raise NotFoundError("Community not found")

        first_name = "Player"
        username: str | None = None

        if init_data:
            verified = verify_telegram_init_data(init_data)
            tg_user = verified.get("user") or {}
            if tg_user.get("id") == tg_user_id:
                first_name = str(tg_user.get("first_name") or "Player").strip() or "Player"
                username_raw = tg_user.get("username")
                username = str(username_raw).strip() if username_raw else None

        active_bot = bot if bot is not None else self.bot
        role: TelegramGroupRole | None = await resolve_telegram_group_role(
            active_bot,
            chat_id=community.chat_id,
            tg_user_id=tg_user_id,
        )
        if active_bot is not None and role is None:
            raise ForbiddenError("User is not a member of the community Telegram chat")

        user = await repo.upsert_from_telegram(
            tg_user_id=tg_user_id,
            first_name=first_name,
            username=username,
        )
        display_name = _format_player_display_name(
            first_name=first_name,
            username=username,
            tg_user_id=tg_user_id,
        )
        await repo.ensure_community_player(
            community_id=community_id,
            user_id=user.id,
            tg_user_id=tg_user_id,
            display_name=display_name,
            username=username,
            role=role,
        )
        await self.session.commit()
        return UserProfileResponse(
            id=user.id,
            tg_user_id=user.tg_user_id,
            username=user.username,
            first_name=user.first_name,
            role=str(role) if role is not None else None,
        )
