from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

TelegramGroupRole = Literal["creator", "administrator", "member"]
PlayerGender = Literal["male", "female", "unknown"]


def _normalize_username(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip().lstrip("@").strip()
    return cleaned or None


class PlayerCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    role: TelegramGroupRole = "member"
    gender: PlayerGender = "unknown"
    telegram_id: int | None = None
    telegram_username: str | None = Field(default=None, max_length=64)
    user_id: UUID | None = None
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name must not be blank")
        return cleaned

    @field_validator("telegram_username")
    @classmethod
    def _validate_username(cls, value: str | None) -> str | None:
        return _normalize_username(value)


class PlayerUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    role: TelegramGroupRole | None = None
    gender: PlayerGender | None = None
    telegram_id: int | None = None
    telegram_username: str | None = Field(default=None, max_length=64)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name must not be blank")
        return cleaned

    @field_validator("telegram_username")
    @classmethod
    def _validate_username(cls, value: str | None) -> str | None:
        return _normalize_username(value)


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
