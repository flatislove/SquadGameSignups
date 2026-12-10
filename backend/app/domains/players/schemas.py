from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

TelegramGroupRole = Literal["creator", "administrator", "member"]
PlayerGender = Literal["male", "female", "unknown"]

_ALLOWED_ROLES = frozenset({"creator", "administrator", "member"})
_ALLOWED_GENDERS = frozenset({"male", "female", "unknown"})


def _normalize_username(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        cleaned = value.strip().lstrip("@").strip()
        return cleaned or None
    return value


def _normalize_role(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned in _ALLOWED_ROLES:
            return cleaned
    return value


def _normalize_gender(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned in _ALLOWED_GENDERS:
            return cleaned
    return value


def _validate_non_blank_name(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name must not be blank")
        return cleaned
    return value


class PlayerCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(..., min_length=1, max_length=160)
    role: TelegramGroupRole = "member"
    gender: PlayerGender = "unknown"
    telegram_id: int | None = Field(default=None, gt=0)
    telegram_username: str | None = Field(default=None, max_length=64)
    user_id: UUID | None = None
    is_active: bool = True

    @field_validator("name", mode="before")
    @classmethod
    def _validate_name(cls, value: object) -> object:
        return _validate_non_blank_name(value)

    @field_validator("role", mode="before")
    @classmethod
    def _validate_role(cls, value: object) -> object:
        return _normalize_role(value)

    @field_validator("gender", mode="before")
    @classmethod
    def _validate_gender(cls, value: object) -> object:
        return _normalize_gender(value)

    @field_validator("telegram_username", mode="before")
    @classmethod
    def _validate_username(cls, value: object) -> object:
        return _normalize_username(value)


class PlayerUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=160)
    role: TelegramGroupRole | None = None
    gender: PlayerGender | None = None
    telegram_id: int | None = Field(default=None, gt=0)
    telegram_username: str | None = Field(default=None, max_length=64)
    is_active: bool | None = None

    @field_validator("name", mode="before")
    @classmethod
    def _validate_name(cls, value: object) -> object:
        if value is None:
            return None
        return _validate_non_blank_name(value)

    @field_validator("role", mode="before")
    @classmethod
    def _validate_role(cls, value: object) -> object:
        if value is None:
            return None
        return _normalize_role(value)

    @field_validator("gender", mode="before")
    @classmethod
    def _validate_gender(cls, value: object) -> object:
        if value is None:
            return None
        return _normalize_gender(value)

    @field_validator("telegram_username", mode="before")
    @classmethod
    def _validate_username(cls, value: object) -> object:
        return _normalize_username(value)


class PlayerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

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

    @field_validator("role", mode="before")
    @classmethod
    def _coerce_role(cls, value: object) -> object:
        return _normalize_role(value) or "member"

    @field_validator("gender", mode="before")
    @classmethod
    def _coerce_gender(cls, value: object) -> object:
        return _normalize_gender(value) or "unknown"

    @field_validator("telegram_username", mode="before")
    @classmethod
    def _coerce_username(cls, value: object) -> object:
        return _normalize_username(value)
