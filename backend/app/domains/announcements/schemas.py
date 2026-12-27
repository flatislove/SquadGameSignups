from __future__ import annotations

from datetime import date, datetime, time, timezone
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

PublishMode = Literal["immediate", "now", "scheduled"]
NormalizedPublishMode = Literal["immediate", "scheduled"]
AnnouncementStatus = Literal["draft", "scheduled", "published", "cancelled"]

_ALLOWED_STATUSES = frozenset({"draft", "scheduled", "published", "cancelled"})


def _clean_optional_str(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned if cleaned else None
    return value


def _normalize_publish_mode_value(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned in ("immediate", "now", "scheduled"):
            return cleaned
    return value


def _ensure_finite_price(value: Decimal | None) -> Decimal | None:
    if value is None:
        return None
    if not value.is_finite():
        raise ValueError("price must be a finite number")
    return value


class PaymentReminderInput(BaseModel):
    remind_at: datetime

    @field_validator("remind_at", mode="after")
    @classmethod
    def _normalize_remind_at(cls, value: datetime) -> datetime:
        if value.tzinfo is not None:
            return value.astimezone(timezone.utc)
        return value


class AnnouncementCreateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    community_id: UUID
    game_id: UUID | None = None
    preset_id: UUID | None = None
    venue_id: UUID | None = None
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    game_date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    slots_count: int | None = Field(default=None, ge=1, le=100)
    price: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    organizer: str | None = Field(default=None, max_length=120)
    payment_details: str | None = Field(default=None, max_length=256)
    payment_reminders: list[PaymentReminderInput] | None = None
    body: str | None = Field(default=None, max_length=2000)
    target_chat_id: int | None = None
    target_chat_ids: list[int] | None = None
    publish_mode: PublishMode = "immediate"
    publish_at: datetime | None = None

    @field_validator(
        "title",
        "description",
        "organizer",
        "payment_details",
        "body",
        mode="before",
    )
    @classmethod
    def _clean_text_fields(cls, value: object) -> object:
        return _clean_optional_str(value)

    @field_validator("publish_mode", mode="before")
    @classmethod
    def _normalize_publish_mode_input(cls, value: object) -> object:
        return _normalize_publish_mode_value(value)

    @field_validator("price", mode="after")
    @classmethod
    def _validate_price(cls, value: Decimal | None) -> Decimal | None:
        return _ensure_finite_price(value)

    @model_validator(mode="after")
    def validate_schedule_and_time(self) -> AnnouncementCreateRequest:
        if self.target_chat_id == 0:
            raise ValueError("target_chat_id must be a non-zero Telegram chat ID")
        if self.target_chat_id is None and self.target_chat_ids:
            for chat_id in self.target_chat_ids:
                if chat_id:
                    self.target_chat_id = int(chat_id)
                    break
        if self.publish_mode == "scheduled" and self.publish_at is None:
            raise ValueError("publish_at is required when publish_mode is 'scheduled'")
        if self.publish_at is not None and self.publish_at.tzinfo is not None:
            self.publish_at = self.publish_at.astimezone(timezone.utc)
        if (
            self.start_time is not None
            and self.end_time is not None
            and self.end_time <= self.start_time
        ):
            raise ValueError("end_time must be after start_time")
        return self

    def normalized_publish_mode(self) -> NormalizedPublishMode:
        if self.publish_mode == "now":
            return "immediate"
        return self.publish_mode


class AnnouncementUpdateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    body: str | None = Field(default=None, max_length=2000)
    venue_id: UUID | None = None
    game_date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    slots_count: int | None = Field(default=None, ge=1, le=100)
    price: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    organizer: str | None = Field(default=None, max_length=120)
    payment_details: str | None = Field(default=None, max_length=256)
    payment_reminders: list[PaymentReminderInput] | None = None
    target_chat_id: int | None = None
    publish_mode: PublishMode | None = None
    publish_at: datetime | None = None

    @field_validator(
        "title",
        "description",
        "body",
        "organizer",
        "payment_details",
        mode="before",
    )
    @classmethod
    def _clean_text_fields(cls, value: object) -> object:
        return _clean_optional_str(value)

    @field_validator("publish_mode", mode="before")
    @classmethod
    def _normalize_publish_mode_input(cls, value: object) -> object:
        return _normalize_publish_mode_value(value)

    @field_validator("price", mode="after")
    @classmethod
    def _validate_price(cls, value: Decimal | None) -> Decimal | None:
        return _ensure_finite_price(value)

    @model_validator(mode="after")
    def validate_schedule(self) -> AnnouncementUpdateRequest:
        if self.target_chat_id == 0:
            raise ValueError("target_chat_id must be a non-zero Telegram chat ID")
        if self.publish_mode == "scheduled" and self.publish_at is None:
            raise ValueError("publish_at is required when publish_mode is 'scheduled'")
        if self.publish_at is not None and self.publish_at.tzinfo is not None:
            self.publish_at = self.publish_at.astimezone(timezone.utc)
        if (
            self.start_time is not None
            and self.end_time is not None
            and self.end_time <= self.start_time
        ):
            raise ValueError("end_time must be after start_time")
        return self


class AnnouncementResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    community_id: UUID | None = None
    game_id: UUID | None = None
    target_chat_id: int | None = None
    author_user_id: UUID | None = None
    created_by_user_id: UUID | None = None
    status: AnnouncementStatus | None = None
    publish_mode: str = "immediate"
    title: str = ""
    description: str | None = None
    body: str = ""
    publish_at: datetime | None = None
    published_messages: list[Any] | dict[str, Any] | None = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime | None = None

    @field_validator("status", mode="before")
    @classmethod
    def _normalize_status(cls, value: object) -> object:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = value.strip().lower()
            if cleaned in _ALLOWED_STATUSES:
                return cleaned
        return value

    @field_validator("published_messages", mode="before")
    @classmethod
    def _default_published_messages(cls, value: object) -> object:
        if value is None:
            return []
        return value

    @model_validator(mode="before")
    @classmethod
    def sync_author_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            copied = dict(data)
            if copied.get("author_user_id") is None and copied.get("created_by_user_id") is not None:
                copied["author_user_id"] = copied["created_by_user_id"]
            elif copied.get("created_by_user_id") is None and copied.get("author_user_id") is not None:
                copied["created_by_user_id"] = copied["author_user_id"]
            return copied
        return data
