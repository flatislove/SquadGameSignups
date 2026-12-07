from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.domains.communities.models import CommunityRole


def _normalize_username(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip().lstrip("@")
    return cleaned or None


class ParticipantCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    role: CommunityRole = CommunityRole.MEMBER
    telegram_username: str | None = Field(default=None, max_length=128)
    telegram_id: int | None = Field(default=None, gt=0)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("name must not be blank")
        return trimmed

    @field_validator("telegram_username")
    @classmethod
    def _clean_username(cls, value: str | None) -> str | None:
        return _normalize_username(value)


class ParticipantUpdateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    role: CommunityRole = CommunityRole.MEMBER
    telegram_username: str | None = Field(default=None, max_length=128)
    telegram_id: int | None = Field(default=None, gt=0)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("name must not be blank")
        return trimmed

    @field_validator("telegram_username")
    @classmethod
    def _clean_username(cls, value: str | None) -> str | None:
        return _normalize_username(value)


class ParticipantResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    community_id: UUID
    name: str
    role: CommunityRole = CommunityRole.MEMBER
    telegram_username: str | None = None
    telegram_id: int | None = None
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None