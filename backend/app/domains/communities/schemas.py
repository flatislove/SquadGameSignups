from __future__ import annotations

from datetime import datetime, time
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from backend.app.domains.communities.models import CommunityRole


class CommunityCreateRequest(BaseModel):
    chat_id: int
    chat_type: str = Field(default="group", min_length=1, max_length=32)
    title: str = Field(..., min_length=1, max_length=128)
    default_start_time: time | None = None
    default_duration_minutes: int | None = Field(default=None, ge=1, le=1440)
    default_venue_id: UUID | None = None


class CommunityUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=128)
    is_active: bool | None = None
    default_start_time: time | None = None
    default_duration_minutes: int | None = Field(default=None, ge=1, le=1440)
    default_venue_id: UUID | None = None


class TelegramGroupUpsertIn(BaseModel):
    telegram_chat_id: int
    title: str = Field(..., min_length=1, max_length=128)
    chat_type: str = Field(default="group", max_length=32)


class CommunityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    chat_id: int
    chat_type: str
    title: str
    is_active: bool
    default_start_time: time | None = None
    default_duration_minutes: int | None = None
    default_venue_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class AccessibleCommunityResponse(CommunityResponse):
    role: CommunityRole