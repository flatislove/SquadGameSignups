from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from backend.app.domains.communities.models import CommunityRole


class CommunityCreateRequest(BaseModel):
    chat_id: int
    chat_type: str = Field(default="group", min_length=1, max_length=32)
    title: str = Field(..., min_length=1, max_length=128)


class CommunityUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=128)
    is_active: bool | None = None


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
    created_at: datetime
    updated_at: datetime


class AccessibleCommunityResponse(CommunityResponse):
    role: CommunityRole