from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.games.models import PaymentStatus
from backend.app.domains.signups.schemas import (
    AdminAddPlayerSignupRequest,
    PaymentStatusChangeRequest,
    SignupGamePagePayload,
    SignupGroupGame,
    SignupStatusChangeRequest,
)
from backend.app.domains.signups.service import SignupsService

router = APIRouter(prefix="/signups", tags=["signups"])


@dataclass(frozen=True)
class CurrentUser:
    id: UUID
    telegram_id: int
    username: str | None
    display_name: str


def _format_display_name(
    first_name: str | None,
    username: str | None,
    telegram_id: int,
) -> str:
    clean_first = (first_name or "").strip()
    if clean_first:
        return clean_first
    clean_username = (username or "").strip()
    if clean_username:
        return clean_username
    return f"tg_{telegram_id}"


def _get_bot_from_request(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


async def get_current_user(
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CurrentUser:
    user = await SignupsService(session).get_or_create_current_user(tg_user_id)
    return CurrentUser(
        id=user.id,
        telegram_id=user.tg_user_id,
        username=user.username,
        display_name=_format_display_name(
            user.first_name,
            user.username,
            user.tg_user_id,
        ),
    )


@router.get("/games", response_model=list[SignupGroupGame])
async def list_signup_games(
    request: Request,
    community_id: UUID | None = Query(default=None),
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[SignupGroupGame]:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    return await service.get_available_games(
        community_id=community_id,
        tg_user_id=current_user.telegram_id,
    )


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
        actor_tg_user_id=current_user.telegram_id,
    )

@router.post("/{game_id}/entries/{signup_id}/pay-with-balance", response_model=dict)
async def pay_signup_with_balance(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    result = await service.mark_signup_paid(
        game_id=game_id,
        signup_id=signup_id,
        actor_tg_user_id=tg_user_id,
    )
    return result

@router.post("/{game_id}/entries/{signup_id}/refund", response_model=dict)
async def refund_signup(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    result = await service.refund_to_balance(
        game_id=game_id,
        signup_id=signup_id,
        actor_tg_user_id=tg_user_id,
    )
    return result

