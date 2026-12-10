from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.domains.communities.models import CommunityRole

_ALLOWED_CHAT_TYPES = frozenset({"group", "supergroup", "channel", "private"})


def _normalize_chat_type(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned not in _ALLOWED_CHAT_TYPES:
            raise ValueError(
                f"chat_type must be one of {sorted(_ALLOWED_CHAT_TYPES)}"
            )
        return cleaned
    return value


class CommunityCreateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    chat_id: int = Field(..., ne=0)
    chat_type: str = Field(default="group", min_length=1, max_length=32)
    title: str = Field(..., min_length=1, max_length=128)

    @field_validator("chat_type", mode="before")
    @classmethod
    def _validate_chat_type(cls, v: object) -> object:
        return _normalize_chat_type(v)


class CommunityUpdateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str | None = Field(default=None, min_length=1, max_length=128)
    is_active: bool | None = None


class TelegramGroupUpsertIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    telegram_chat_id: int = Field(..., ne=0)
    title: str = Field(..., min_length=1, max_length=128)
    chat_type: str = Field(default="group", max_length=32)

    @field_validator("chat_type", mode="before")
    @classmethod
    def _validate_chat_type(cls, v: object) -> object:
        return _normalize_chat_type(v)


class CommunityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    chat_id: int
    chat_type: str
    title: str
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AccessibleCommunityResponse(CommunityResponse):
    role: CommunityRole
