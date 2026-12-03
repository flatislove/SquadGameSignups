from __future__ import annotations

from datetime import date, datetime, time
from typing import Literal
from pydantic import BaseModel, Field


class PaymentReminderSchema(BaseModel):
    day: str = Field(default="", max_length=64)
    time: str = Field(default="", max_length=64)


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
    payment_reminders: list[PaymentReminderSchema] = Field(default_factory=list)
    target_chat_ids: list[int] | None = None


class GameUpdateSchema(BaseModel):
    chat_id: int | None = None
    venue_id: str | None = None
    date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    entry_fee: float | None = Field(default=None, ge=0)
    player_limit: int | None = Field(default=None, gt=0)
    organizer_name: str | None = None
    payment_details: str | None = None
    status: Literal["draft", "scheduled", "open", "live", "closed", "cancelled"] | None = None
    publish_at: datetime | None = None
    payment_reminders: list[PaymentReminderSchema] | None = None


class AnnouncementSaveSchema(BaseModel):
    target_chat_ids: list[int] | None = None
    publish_mode: Literal["immediate", "scheduled"] = "immediate"
    publish_at: datetime | None = None
    status: Literal["draft", "scheduled", "published", "cancelled"] = "draft"
    payment_reminders: list[PaymentReminderSchema] | None = None


class SignupCreateSchema(BaseModel):
    game_id: str
    player_id: str
    signup_status: Literal["confirmed", "reserve", "cancelled"] = "confirmed"