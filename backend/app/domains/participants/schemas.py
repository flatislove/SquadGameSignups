from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.domains.communities.models import CommunityRole

ParticipantGender = Literal["male", "female", "unknown"]

_ALLOWED_GENDERS = frozenset({"male", "female", "unknown"})


def _normalize_username(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        cleaned = value.strip().lstrip("@").strip()
        return cleaned or None
    return value


def _normalize_gender(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned in _ALLOWED_GENDERS:
            return cleaned
    return value


def _validate_non_blank_name(value: object) -> object:
    if isinstance(value, str):
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("name must not be blank")
        return trimmed
    return value


class ParticipantCreateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(..., min_length=1, max_length=160)
    role: CommunityRole = CommunityRole.MEMBER
    gender: ParticipantGender = "unknown"
    telegram_username: str | None = Field(default=None, max_length=64)
    telegram_id: int | None = Field(default=None, gt=0)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, value: object) -> object:
        return _validate_non_blank_name(value)

    @field_validator("gender", mode="before")
    @classmethod
    def _clean_gender(cls, value: object) -> object:
        return _normalize_gender(value)

    @field_validator("telegram_username", mode="before")
    @classmethod
    def _clean_username(cls, value: object) -> object:
        return _normalize_username(value)


class ParticipantUpdateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=160)
    role: CommunityRole | None = None
    gender: ParticipantGender | None = None
    telegram_username: str | None = Field(default=None, max_length=64)
    telegram_id: int | None = Field(default=None, gt=0)
    is_active: bool | None = None

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, value: object) -> object:
        if value is None:
            return None
        return _validate_non_blank_name(value)

    @field_validator("gender", mode="before")
    @classmethod
    def _clean_gender(cls, value: object) -> object:
        if value is None:
            return None
        return _normalize_gender(value)

    @field_validator("telegram_username", mode="before")
    @classmethod
    def _clean_username(cls, value: object) -> object:
        return _normalize_username(value)


class ParticipantResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    community_id: UUID
    name: str
    role: CommunityRole = CommunityRole.MEMBER
    gender: ParticipantGender = "unknown"
    telegram_username: str | None = None
    telegram_id: int | None = None
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @field_validator("gender", mode="before")
    @classmethod
    def _coerce_gender(cls, value: object) -> object:
        return _normalize_gender(value) or "unknown"

    @field_validator("telegram_username", mode="before")
    @classmethod
    def _coerce_username(cls, value: object) -> object:
        return _normalize_username(value)
