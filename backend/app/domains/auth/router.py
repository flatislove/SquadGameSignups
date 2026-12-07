from __future__ import annotations

from uuid import NAMESPACE_DNS, UUID, uuid5

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import UnauthorizedError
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
from backend.app.domains.players.models import Player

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


async def _ensure_community_player(
    session: AsyncSession,
    *,
    community_id: UUID,
    user: User,
    tg_user_id: int,
    first_name: str,
    last_name: str | None,
    username: str | None,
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
        session.add(player)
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
        last_name=None,
        is_superuser=False,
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
    await _ensure_community_player(
        session,
        community_id=payload.community_id,
        user=user,
        tg_user_id=tg_user_id,
        first_name=first_name,
        last_name=last_name,
        username=username,
    )
    await session.commit()
    return UserProfileResponse.model_validate(user)