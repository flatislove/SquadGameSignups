from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from backend.app.domains.communities.models import CommunityRole


class CommunityCreateRequest(BaseModel):
    slug: str = Field(..., min_length=2, max_length=64, pattern=r"^[a-z0-9_-]+$")
    name: str = Field(..., min_length=1, max_length=128)
    description: str | None = Field(default=None, max_length=512)
    default_recipient: str | None = Field(default=None, max_length=256)


class CommunityUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=128)
    title: str | None = Field(default=None, min_length=1, max_length=128)
    description: str | None = Field(default=None, max_length=512)
    default_recipient: str | None = Field(default=None, max_length=256)
    is_active: bool | None = None


class TelegramGroupUpsertIn(BaseModel):
    telegram_chat_id: int
    title: str = Field(..., min_length=1, max_length=128)
    chat_type: str = Field(default="group", max_length=32)
    added_by_telegram_id: int | None = None
    added_by_username: str | None = None
    added_by_full_name: str | None = None


class CommunityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    chat_id: int | None = None
    chat_type: str = "group"
    slug: str
    name: str
    title: str
    owner_user_id: int | None = None
    description: str | None = None
    default_recipient: str | None = None
    is_active: bool
    created_at: datetime


class CommunityMemberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    community_id: int
    user_id: int
    role: CommunityRole
    joined_at: datetime