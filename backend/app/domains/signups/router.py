from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import UnauthorizedError
from backend.app.core.security import verify_session_token
from backend.app.db.session import get_db_session
from backend.app.domains.signups.models import UserReadModel
from backend.app.domains.signups.schemas import SignupGamePagePayload, SignupGroupGame
from backend.app.domains.signups.service import SignupsService

router = APIRouter(prefix="/signups", tags=["signups"])


@dataclass
class CurrentUser:
    id: UUID
    telegram_id: int
    username: str | None
    display_name: str


class AdminAddPlayerSignupRequest(BaseModel):
    player_id: UUID


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization header",
        )
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Authorization header format",
        )
    return parts[1].strip()


def _format_display_name(
    first_name: str | None,
    username: str | None,
    telegram_id: int,
) -> str:
    if first_name and first_name.strip():
        return first_name.strip()
    if username and username.strip():
        return username.strip()
    return f"tg_{telegram_id}"


def _get_bot_from_request(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


async def get_current_user(
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> CurrentUser:
    token = _extract_bearer_token(authorization)
    try:
        tg_user_id = verify_session_token(token)
    except UnauthorizedError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc) or "Invalid session token",
        ) from exc

    stmt = select(UserReadModel).where(UserReadModel.telegram_id == tg_user_id)
    user = (await session.execute(stmt)).scalar_one_or_none()
    if user is None:
        now = datetime.now(timezone.utc)
        user = UserReadModel(
            id=uuid4(),
            telegram_id=tg_user_id,
            username=None,
            first_name=None,
            created_at=now,
            updated_at=now,
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)

    return CurrentUser(
        id=user.id,
        telegram_id=user.telegram_id,
        username=user.username,
        display_name=_format_display_name(
            user.first_name,
            user.username,
            user.telegram_id,
        ),
    )


@router.get("/games", response_model=list[SignupGroupGame])
async def list_signup_games(
    community_id: UUID | None = Query(default=None),
    _: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[SignupGroupGame]:
    service = SignupsService(session)
    return await service.get_available_games(community_id=community_id)


@router.get("/{game_id}", response_model=SignupGamePagePayload)
async def get_signup_game_details(
    game_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> SignupGamePagePayload:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    return await service.get_game_details(
        game_id=game_id,
        user_id=current_user.id,
        tg_user_id=current_user.telegram_id,
        telegram_username=current_user.username,
        display_name=current_user.display_name,
    )


@router.post("/{game_id}", status_code=status.HTTP_204_NO_CONTENT)
async def create_game_signup(
    game_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.signup_for_game(
        game_id=game_id,
        user_id=current_user.id,
        tg_user_id=current_user.telegram_id,
        telegram_username=current_user.username,
        display_name=current_user.display_name,
    )


@router.delete("/{game_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_game_signup(
    game_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.cancel_signup(
        game_id=game_id,
        user_id=current_user.id,
        tg_user_id=current_user.telegram_id,
        telegram_username=current_user.username,
        display_name=current_user.display_name,
    )


@router.post("/{game_id}/entries", status_code=status.HTTP_204_NO_CONTENT)
async def add_player_signup_entry(
    game_id: UUID,
    payload: AdminAddPlayerSignupRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.add_player_to_game(
        game_id=game_id,
        player_id=payload.player_id,
        actor_user_id=current_user.id,
        actor_tg_user_id=current_user.telegram_id,
    )


@router.delete("/{game_id}/entries/{signup_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_game_signup_entry(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.remove_signup_entry(
        game_id=game_id,
        signup_id=signup_id,
        actor_user_id=current_user.id,
        actor_tg_user_id=current_user.telegram_id,
    )


@router.post("/{game_id}/entries/{signup_id}/pay", status_code=status.HTTP_204_NO_CONTENT)
async def mark_signup_paid(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.mark_signup_paid(
        game_id=game_id,
        signup_id=signup_id,
        user_id=current_user.id,
        actor_tg_user_id=current_user.telegram_id,
    )