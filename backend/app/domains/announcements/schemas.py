from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

PublishMode = Literal["immediate", "now", "scheduled"]
NormalizedPublishMode = Literal["immediate", "scheduled"]
AnnouncementStatus = Literal["draft", "scheduled", "published", "cancelled"]


class AnnouncementCreateRequest(BaseModel):
    community_id: UUID
    title: str = Field(..., min_length=1, max_length=160)
    body: str = Field(..., min_length=1, max_length=4000)

    game_id: UUID | None = None
    venue_id: UUID | None = None
    game_date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    slots_count: int = Field(default=18, ge=1, le=100)
    price: Decimal | None = Field(default=None, ge=0)
    organizer: str | None = Field(default=None, max_length=120)
    payment_details: str | None = Field(default=None, max_length=256)
    publish_mode: PublishMode = "immediate"
    publish_at: datetime | None = None
    target_chat_ids: list[int] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_schedule_and_time(self) -> AnnouncementCreateRequest:
        if self.start_time and self.end_time and self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        if self.publish_mode == "scheduled" and self.publish_at is None:
            raise ValueError("publish_at is required when publish_mode is 'scheduled'")
        return self

    def normalized_publish_mode(self) -> NormalizedPublishMode:
        if self.publish_mode == "now":
            return "immediate"
        return self.publish_mode


class AnnouncementResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    community_id: UUID | None = None
    game_id: UUID | None = None
    author_user_id: UUID | None = None
    created_by_user_id: UUID | None = None
    title: str | None = None
    body: str | None = None
    venue_id: UUID | None = None
    game_date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    slots_count: int = 18
    price: Decimal | None = None
    organizer: str | None = None
    payment_details: str | None = None
    status: AnnouncementStatus | None = None
    publish_mode: str = "immediate"
    publish_at: datetime | None = None
    published_messages: dict[str, Any] | list[Any] | None = None
    target_chat_ids: list[int] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime | None = None

    @model_validator(mode="before")
    @classmethod
    def sync_author_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if data.get("author_user_id") is None and data.get("created_by_user_id") is not None:
                data["author_user_id"] = data["created_by_user_id"]
            elif data.get("created_by_user_id") is None and data.get("author_user_id") is not None:
                data["created_by_user_id"] = data["author_user_id"]
            return data

        author_id = getattr(data, "author_user_id", None)
        created_by_id = getattr(data, "created_by_user_id", None)
        if author_id is None and created_by_id is not None:
            setattr(data, "author_user_id", created_by_id)
        elif created_by_id is None and author_id is not None:
            setattr(data, "created_by_user_id", author_id)
        return data