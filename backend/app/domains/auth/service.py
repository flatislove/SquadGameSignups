from __future__ import annotations

from typing import Any, Literal
from uuid import UUID, uuid4

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ForbiddenError, NotFoundError, UnauthorizedError
from backend.app.core.security import (
    issue_session_token,
    verify_session_token,
    verify_telegram_init_data,
)
from backend.app.domains.auth.models import User
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.auth.schemas import SessionResponse, UserProfileResponse
from backend.app.domains.communities.models import CommunityRole
from backend.app.domains.players.models import Player
from backend.app.domains.signups.models import CommunityReadModel

SESSION_TTL_SECONDS = 60 * 60 * 24 * 7
TelegramGroupRole = Literal["creator", "administrator", "member"]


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


def _normalize_telegram_role(status: str | None) -> TelegramGroupRole | None:
    if status == "creator":
        return "creator"
    if status == "administrator":
        return "administrator"
    if status in ("member", "restricted"):
        return "member"
    return None


async def _resolve_telegram_group_role(
    bot: Any | None,
    *,
    chat_id: int,
    tg_user_id: int,
) -> TelegramGroupRole | None:
    if bot is None:
        return None
    try:
        member = await bot.get_chat_member(chat_id=chat_id, user_id=tg_user_id)
    except Exception:
        return None
    return _normalize_telegram_role(getattr(member, "status", None))


class AuthService:
    def __init__(
        self,
        session: AsyncSession | None = None,
        bot: Any | None = None,
    ) -> None:
        self.session = session
        self.bot = bot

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

    async def apply_community(
        self,
        *,
        bearer_token: str,
        community_id: UUID,
        init_data: str | None = None,
        bot: Any | None = None,
    ) -> UserProfileResponse:
        if self.session is None:
            raise RuntimeError("Database session is required for apply_community")

        tg_user_id = verify_session_token(bearer_token)

        community = (
            await self.session.execute(
                select(CommunityReadModel).where(
                    CommunityReadModel.id == community_id,
                    CommunityReadModel.is_active.is_(True),
                )
            )
        ).scalar_one_or_none()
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
        role = await _resolve_telegram_group_role(
            active_bot,
            chat_id=community.chat_id,
            tg_user_id=tg_user_id,
        )
        if active_bot is not None and role is None:
            raise ForbiddenError("User is not a member of the community Telegram chat")

        repo = AuthRepository(self.session)
        user = await repo.upsert_from_telegram(
            tg_user_id=tg_user_id,
            first_name=first_name,
            username=username,
        )
        await self._ensure_community_player(
            community_id=community_id,
            user=user,
            tg_user_id=tg_user_id,
            first_name=first_name,
            username=username,
            role=role,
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
        username: str | None,
        role: TelegramGroupRole | None = None,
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

        display_name = _format_player_display_name(
            first_name=first_name,
            username=username,
            tg_user_id=tg_user_id,
        )
        resolved_role = CommunityRole(role or "member")

        if player is None:
            player = Player(
                id=uuid4(),
                community_id=community_id,
                user_id=user.id,
                telegram_id=tg_user_id,
                telegram_username=username,
                name=display_name,
                role=resolved_role,
                is_active=True,
            )
            self.session.add(player)
        else:
            player.user_id = user.id
            player.telegram_id = tg_user_id
            player.telegram_username = username
            player.is_active = True
            if role is not None and player.role != resolved_role:
                player.role = resolved_role
            if not player.name or not player.name.strip():
                player.name = display_name

        await self.session.flush()
        return player