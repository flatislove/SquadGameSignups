from __future__ import annotations

from typing import Any, Literal
from uuid import NAMESPACE_DNS, UUID, uuid4, uuid5

from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ForbiddenError, NotFoundError, UnauthorizedError
from backend.app.core.security import verify_telegram_init_data
from backend.app.db.session import get_db_session
from backend.app.domains.auth.models import User
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.auth.schemas import (
    SessionResponse,
    TelegramAuthRequest,
    UserProfileResponse,
)
from backend.app.domains.auth.service import AuthService
from backend.app.domains.communities.models import CommunityRole
from backend.app.domains.players.models import Player
from backend.app.domains.signups.models import CommunityReadModel

router = APIRouter(prefix="/auth", tags=["auth"])

TelegramGroupRole = Literal["creator", "administrator", "member"]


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


async def _fetch_telegram_group_role(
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


async def _ensure_community_player(
    session: AsyncSession,
    *,
    community_id: UUID,
    user: User,
    tg_user_id: int,
    first_name: str,
    username: str | None,
    role: TelegramGroupRole | None,
) -> Player:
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
    result = await session.execute(stmt)
    player = result.scalars().first()

    resolved_role = CommunityRole(role or "member")

    if player is None:
        player = Player(
            id=uuid4(),
            community_id=community_id,
            user_id=user.id,
            telegram_id=tg_user_id,
            telegram_username=username,
            name=_format_player_display_name(
                first_name=first_name,
                username=username,
                tg_user_id=tg_user_id,
            ),
            role=resolved_role,
            is_active=True,
        )
        session.add(player)
    else:
        player.user_id = user.id
        player.telegram_id = tg_user_id
        player.telegram_username = username
        player.is_active = True
        if role is not None and player.role != resolved_role:
            player.role = resolved_role
        if not player.name or not player.name.strip():
            player.name = _format_player_display_name(
                first_name=first_name,
                username=username,
                tg_user_id=tg_user_id,
            )

    await session.flush()
    return player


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
    )


@router.post("/apply", response_model=UserProfileResponse)
async def auth_apply_community(
    payload: ApplyCommunityRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> UserProfileResponse:
    token = _extract_bearer_token(authorization)
    tg_user_id = await AuthService().get_current_tg_user_id(token)

    community = (
        await session.execute(
            select(CommunityReadModel).where(
                CommunityReadModel.id == payload.community_id,
                CommunityReadModel.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if community is None:
        raise NotFoundError("Community not found")

    first_name = "Player"
    username: str | None = None

    if payload.init_data:
        verified = verify_telegram_init_data(payload.init_data)
        tg_user = verified.get("user") or {}
        if tg_user.get("id") == tg_user_id:
            first_name = str(tg_user.get("first_name") or "Player").strip() or "Player"
            username_raw = tg_user.get("username")
            username = str(username_raw).strip() if username_raw else None

    bot = getattr(request.app.state, "bot", None)
    role = await _fetch_telegram_group_role(
        bot,
        chat_id=community.chat_id,
        tg_user_id=tg_user_id,
    )
    if bot is not None and role is None:
        raise ForbiddenError("User is not a member of the community Telegram chat")

    repo = AuthRepository(session)
    user = await repo.upsert_from_telegram(
        tg_user_id=tg_user_id,
        first_name=first_name,
        username=username,
    )
    await _ensure_community_player(
        session,
        community_id=payload.community_id,
        user=user,
        tg_user_id=tg_user_id,
        first_name=first_name,
        username=username,
        role=role,
    )
    await session.commit()
    return UserProfileResponse.model_validate(user)