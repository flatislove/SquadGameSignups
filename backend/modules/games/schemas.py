from __future__ import annotations

from datetime import date, datetime, time
from typing import Literal
from pydantic import BaseModel, Field


class GameCreateSchema(BaseModel):
    chat_id: int
    venue_id: str | None = None
    date: date
    start_time: time
    end_time: time
    entry_fee: float = Field(default=0, ge=0)
    player_limit: int = Field(default=18, gt=0)
    organizer_name: str = ""
    payment_details: str = ""
    status: Literal["draft", "scheduled", "open", "live", "closed", "cancelled"] = "open"
    publish_at: datetime | None = None


class SignupCreateSchema(BaseModel):
    game_id: str
    player_id: str
    signup_status: Literal["confirmed", "reserve", "cancelled"] = "confirmed"