from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.signups.schemas import (
    AdminAddPlayerSignupRequest,
    PaymentStatusChangeRequest,
    SignupGamePagePayload,
    SignupGroupGame,
    SignupStatusChangeRequest,
    SuggestPlayerSignupRequest,
)
from backend.app.domains.signups.service import SignupsService

router = APIRouter(prefix="/signups", tags=["signups"])


class SignupEntryPatchRequest(BaseModel):
    signup_status: str | None = None
    payment_status: str | None = None


class RefundSignupRequest(BaseModel):
    resolution: Literal["deposit", "cash"] = "deposit"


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
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CurrentUser:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    user = await service.get_or_create_current_user(tg_user_id)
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


@router.post("/{game_id}/suggestions", status_code=status.HTTP_204_NO_CONTENT)
async def suggest_player_signup(
    game_id: UUID,
    payload: SuggestPlayerSignupRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.suggest_player_for_game(
        game_id=game_id,
        target_player_id=payload.player_id,
        target_player_name=payload.player_name,
        suggester_user_id=current_user.id,
        suggester_tg_user_id=current_user.telegram_id,
        suggester_username=current_user.username,
        suggester_display_name=current_user.display_name,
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


@router.patch("/{game_id}/entries/{entry_id}/payment", status_code=status.HTTP_204_NO_CONTENT)
async def update_signup_entry_payment(
    game_id: UUID,
    entry_id: UUID,
    payload: PaymentStatusChangeRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    payment_val = (
        payload.payment_status.value
        if hasattr(payload.payment_status, "value")
        else str(payload.payment_status)
    )
    await service.change_payment_status(
        game_id=game_id,
        signup_id=entry_id,
        payment_status=payment_val,
        actor_tg_user_id=current_user.telegram_id,
    )


@router.patch("/{game_id}/entries/{entry_id}/status", status_code=status.HTTP_204_NO_CONTENT)
async def update_signup_entry_status(
    game_id: UUID,
    entry_id: UUID,
    payload: SignupEntryPatchRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    if payload.payment_status is not None:
        payment_req = PaymentStatusChangeRequest.model_validate(
            {"payment_status": payload.payment_status}
        )
        payment_val = (
            payment_req.payment_status.value
            if hasattr(payment_req.payment_status, "value")
            else str(payment_req.payment_status)
        )
        await service.change_payment_status(
            game_id=game_id,
            signup_id=entry_id,
            payment_status=payment_val,
            actor_tg_user_id=current_user.telegram_id,
        )
        return

    if payload.signup_status is not None:
        status_req = SignupStatusChangeRequest.model_validate(
            {"signup_status": payload.signup_status}
        )
        status_val = (
            status_req.signup_status.value
            if hasattr(status_req.signup_status, "value")
            else str(status_req.signup_status)
        )
        await service.change_signup_status(
            game_id=game_id,
            signup_id=entry_id,
            signup_status=status_val,
            actor_tg_user_id=current_user.telegram_id,
        )
        return

    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail="Expected signup_status or payment_status in request body",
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


@router.post("/{game_id}/entries/{signup_id}/pay-with-balance", response_model=dict[str, Any])
async def pay_signup_with_balance(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    result = await service.mark_signup_paid(
        game_id=game_id,
        signup_id=signup_id,
        actor_tg_user_id=current_user.telegram_id,
    )
    return result if isinstance(result, dict) else {"status": "ok"}


@router.post("/{game_id}/entries/{signup_id}/refund", response_model=dict[str, Any])
async def refund_signup(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    payload: RefundSignupRequest | None = Body(default=None),
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    resolution = payload.resolution if payload is not None else "deposit"
    if resolution == "cash" and hasattr(service.payment_service, "refund_cash"):
        result = await service.payment_service.refund_cash(
            game_id=game_id,
            signup_id=signup_id,
            actor_tg_user_id=current_user.telegram_id,
        )
    else:
        result = await service.refund_to_balance(
            game_id=game_id,
            signup_id=signup_id,
            actor_tg_user_id=current_user.telegram_id,
        )
    return result if isinstance(result, dict) else {"status": "ok"}
