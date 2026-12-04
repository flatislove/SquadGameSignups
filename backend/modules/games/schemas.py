from __future__ import annotations

import datetime as dt
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


class PaymentReminderSchema(BaseModel):
    day: str = Field(default="", max_length=64)
    time: str = Field(default="", max_length=64)


class GameCreateSchema(BaseModel):
    chat_id: int
    venue_id: Optional[str] = None
    date: dt.date
    start_time: dt.time
    end_time: dt.time
    entry_fee: float = Field(default=0, ge=0)
    player_limit: int = Field(default=18, gt=0)
    organizer_name: str = ""
    payment_details: str = ""
    status: Literal["draft", "scheduled", "open", "live", "closed", "cancelled"] = "open"
    publish_at: Optional[dt.datetime] = None
    payment_reminders: list[PaymentReminderSchema] = Field(default_factory=list)
    target_chat_ids: Optional[list[int]] = None


class GameUpdateSchema(BaseModel):
    chat_id: Optional[int] = None
    venue_id: Optional[str] = None
    date: Optional[dt.date] = None
    start_time: Optional[dt.time] = None
    end_time: Optional[dt.time] = None
    entry_fee: Optional[float] = Field(default=None, ge=0)
    player_limit: Optional[int] = Field(default=None, gt=0)
    organizer_name: Optional[str] = None
    payment_details: Optional[str] = None
    status: Optional[Literal["draft", "scheduled", "open", "live", "closed", "cancelled"]] = None
    publish_at: Optional[dt.datetime] = None
    payment_reminders: Optional[list[PaymentReminderSchema]] = None


class AnnouncementSaveSchema(BaseModel):
    target_chat_ids: Optional[list[int]] = None
    publish_mode: Literal["immediate", "scheduled"] = "immediate"
    publish_at: Optional[dt.datetime] = None
    status: Literal["draft", "scheduled", "published", "cancelled"] = "draft"
    payment_reminders: Optional[list[PaymentReminderSchema]] = None


class SignupCreateSchema(BaseModel):
    game_id: str
    player_id: Optional[str] = None
    telegram_id: Optional[int] = None
    chat_id: Optional[int] = None
    signup_status: Literal["confirmed", "reserve", "cancelled"] = "confirmed"


class GameListItemSchema(BaseModel):
    id: str
    chat_id: Optional[int] = None
    venue_id: Optional[str] = None
    date: Optional[str] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    entry_fee: float = 0.0
    player_limit: int = 18
    signed_up_count: int = 0
    signups_count: int = 0
    signups: list[dict[str, Any]] = Field(default_factory=list)
    status: str = "open"