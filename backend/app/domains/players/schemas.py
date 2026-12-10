from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from backend.app.domains.communities.telegram_roles import TelegramRole

TelegramGroupRole = TelegramRole | Literal["creator", "administrator", "member"]
PlayerGender = Literal["male", "female", "unknown"]


class PlayerCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    role: TelegramGroupRole = "member"
    gender: PlayerGender = "unknown"
    telegram_id: int | None = None
    telegram_username: str | None = Field(default=None, max_length=64)
    user_id: UUID | None = None
    is_active: bool = True


class PlayerUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    role: TelegramGroupRole | None = None
    gender: PlayerGender | None = None
    telegram_id: int | None = None
    telegram_username: str | None = Field(default=None, max_length=64)
    is_active: bool | None = None


class PlayerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    community_id: UUID
    user_id: UUID | None = None
    telegram_id: int | None = None
    telegram_username: str | None = None
    name: str
    role: TelegramGroupRole = "member"
    gender: PlayerGender = "unknown"
    is_active: bool = True
    created_at: datetime
    updated_at: datetime
