from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException, Query

from backend.core.auth import CurrentUser, get_current_user
from backend.modules.signups.schemas import (
    GameSignupDetailsDTO,
    SignupActionResponse,
    SignupRequest,
)
from backend.modules.signups.service import SignupError, SignupsService

router = APIRouter(prefix="/api/games", tags=["signups"])
service = SignupsService()


@router.get("/{game_id}", response_model=GameSignupDetailsDTO)
async def get_game_details(
    game_id: str,
    chat_id: int | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> GameSignupDetailsDTO:
    try:
        return await service.get_game_details(game_id=game_id, user=user, chat_id=chat_id)
    except SignupError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/{game_id}/signup", response_model=SignupActionResponse)
async def signup_for_game(
    game_id: str,
    payload: SignupRequest | None = Body(default=None),
    chat_id: int | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> SignupActionResponse:
    req = payload.model_copy(deep=True) if payload is not None else SignupRequest()
    resolved_chat_id = chat_id if chat_id is not None else req.chat_id
    if resolved_chat_id is not None and req.chat_id is None:
        req.chat_id = resolved_chat_id
    try:
        return await service.signup(
            game_id=game_id,
            user=user,
            chat_id=resolved_chat_id,
            request=req,
        )
    except SignupError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.delete("/{game_id}/signup", response_model=SignupActionResponse)
async def cancel_game_signup(
    game_id: str,
    chat_id: int | None = Query(default=None),
    telegram_id: int | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> SignupActionResponse:
    try:
        return await service.cancel_signup(
            game_id=game_id,
            user=user,
            chat_id=chat_id,
            telegram_id=telegram_id,
        )
    except SignupError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc