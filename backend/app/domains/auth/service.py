from __future__ import annotations

from uuid import NAMESPACE_DNS, UUID, uuid5

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import UnauthorizedError
from backend.app.core.security import (
    issue_session_token,
    verify_session_token,
    verify_telegram_init_data,
)
from backend.app.domains.auth.models import User
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.auth.schemas import SessionResponse, UserProfileResponse
from backend.app.domains.players.models import Player

SESSION_TTL_SECONDS = 60 * 60 * 24 * 7


def _format_player_display_name(
    *,
    first_name: str,
    last_name: str | None,
    username: str | None,
    tg_user_id: int,
) -> str:
    full_name = " ".join(part for part in (first_name, last_name) if part and part.strip()).strip()
    if full_name:
        return full_name
    if username and username.strip():
        return username.strip()
    return f"Player {tg_user_id}"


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
            is_superuser=False,
        )
        return SessionResponse(
            access_token=token,
            expires_in=SESSION_TTL_SECONDS,
            user=profile,
        )

    async def get_current_tg_user_id(self, bearer_token: str) -> int:
        return verify_session_token(bearer_token)

    async def apply_community(
        self,
        *,
        bearer_token: str,
        community_id: UUID,
        init_data: str | None = None,
    ) -> UserProfileResponse:
        if self.session is None:
            raise RuntimeError("Database session is required for apply_community")

        tg_user_id = verify_session_token(bearer_token)

        first_name = "Player"
        last_name: str | None = None
        username: str | None = None

        if init_data:
            verified = verify_telegram_init_data(init_data)
            tg_user = verified.get("user") or {}
            if tg_user.get("id") == tg_user_id:
                first_name = str(tg_user.get("first_name") or "Player").strip() or "Player"
                last_name_raw = tg_user.get("last_name")
                last_name = str(last_name_raw).strip() if last_name_raw else None
                username_raw = tg_user.get("username")
                username = str(username_raw).strip() if username_raw else None

        repo = AuthRepository(self.session)
        user = await repo.upsert_from_telegram(
            tg_user_id=tg_user_id,
            first_name=first_name,
            last_name=last_name,
            username=username,
        )
        await self._ensure_community_player(
            community_id=community_id,
            user=user,
            tg_user_id=tg_user_id,
            first_name=first_name,
            last_name=last_name,
            username=username,
        )
        await self.session.commit()
        return UserProfileResponse.model_validate(user)

    async def _ensure_community_player(
        self,
        *,
        community_id: UUID,
        user: User,
        tg_user_id: int,
        first_name: str,
        last_name: str | None,
        username: str | None,
    ) -> Player:
        assert self.session is not None
        stmt = (
            select(Player)
            .where(
                Player.community_id == community_id,
                or_(
                    Player.user_id == user.id,
                    Player.telegram_id == tg_user_id,
                ),
            )
            .order_by((Player.user_id == user.id).desc())
        )
        result = await self.session.execute(stmt)
        player = result.scalars().first()

        if player is None:
            player = Player(
                community_id=community_id,
                user_id=user.id,
                telegram_id=tg_user_id,
                telegram_username=username,
                name=_format_player_display_name(
                    first_name=first_name,
                    last_name=last_name,
                    username=username,
                    tg_user_id=tg_user_id,
                ),
                gender=getattr(user, "gender", "unknown"),
                is_active=True,
            )
            self.session.add(player)
        else:
            player.user_id = user.id
            player.telegram_id = tg_user_id
            player.telegram_username = username
            player.is_active = True
            if not player.name or not player.name.strip():
                player.name = _format_player_display_name(
                    first_name=first_name,
                    last_name=last_name,
                    username=username,
                    tg_user_id=tg_user_id,
                )

        await self.session.flush()
        return player