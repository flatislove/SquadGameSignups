from __future__ import annotations

from datetime import datetime, time
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from backend.app.domains.communities.models import CommunityRole


class CommunityCreateRequest(BaseModel):
    chat_id: int
    chat_type: str = Field(default="group", min_length=1, max_length=32)
    title: str = Field(..., min_length=1, max_length=128)
    default_player_limit: int = Field(default=18, ge=1, le=200)
    default_start_time: time | None = None
    default_venue_id: UUID | None = None
    scoreboard_enabled: bool = False
    game_day_weekday: int | None = Field(default=None, ge=0, le=6)
    settings: dict = Field(default_factory=lambda: {"use_scoreboard": False})


class CommunityUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=128)
    is_active: bool | None = None
    default_player_limit: int | None = Field(default=None, ge=1, le=200)
    default_start_time: time | None = None
    default_venue_id: UUID | None = None
    scoreboard_enabled: bool | None = None
    game_day_weekday: int | None = Field(default=None, ge=0, le=6)
    settings: dict | None = None


class TelegramGroupUpsertIn(BaseModel):
    telegram_chat_id: int
    title: str = Field(..., min_length=1, max_length=128)
    chat_type: str = Field(default="group", max_length=32)


class CommunityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    chat_id: int
    chat_type: str
    title: str
    is_active: bool
    default_player_limit: int
    default_start_time: time | None = None
    default_venue_id: UUID | None = None
    scoreboard_enabled: bool
    game_day_weekday: int | None = None
    settings: dict
    created_at: datetime
    updated_at: datetime


class CommunityMemberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    community_id: int
    user_id: int
    role: CommunityRole
    created_at: datetime
    updated_at: datetime