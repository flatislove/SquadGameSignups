from __future__ import annotations

from typing import Any, Optional
from pydantic import BaseModel, Field


class SignupRequest(BaseModel):
    chat_id: Optional[int] = None
    player_id: Optional[int | str] = None
    telegram_id: Optional[int] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    full_name: Optional[str] = None
    username: Optional[str] = None
    comment: Optional[str] = Field(default=None, max_length=500)


class ParticipantDTO(BaseModel):
    player_id: int | str
    telegram_id: Optional[int] = None
    chat_id: Optional[int] = None
    full_name: str = ""
    first_name: Optional[str] = None
    username: Optional[str] = None
    is_paid: bool = False


class GameSignupDetailsDTO(BaseModel):
    id: int | str
    chat_id: Optional[int] = None
    title: str
    date: Optional[str] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    venue_name: Optional[str] = None
    status: str = "open"
    entry_fee: float = 0.0
    player_limit: int = 0
    signed_up_count: int = 0
    is_signed_up: bool = False
    is_closed: bool = False
    signups: list[ParticipantDTO] = Field(default_factory=list)
    extra: dict[str, Any] = Field(default_factory=dict)


class SignupActionResponse(BaseModel):
    ok: bool = True
    action: str
    game_id: int | str
    is_signed_up: bool
    signed_up_count: int
    player_limit: int
    balance: Optional[float] = None
    game: GameSignupDetailsDTO