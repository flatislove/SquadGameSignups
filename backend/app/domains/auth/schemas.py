from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _normalize_optional_str(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned if cleaned else None
    return value


class TelegramAuthRequest(BaseModel):
    model_config = ConfigDict(
        populate_by_name=True,
        str_strip_whitespace=True,
    )

    init_data: str = Field(..., min_length=1, alias="initData")


class ApplyCommunityRequest(BaseModel):
    model_config = ConfigDict(
        populate_by_name=True,
        str_strip_whitespace=True,
    )

    community_id: UUID = Field(..., alias="communityId")
    init_data: str | None = Field(default=None, min_length=1, alias="initData")

    @field_validator("init_data", mode="before")
    @classmethod
    def _validate_init_data(cls, v: object) -> object:
        return _normalize_optional_str(v)


class UserProfileResponse(BaseModel):
    model_config = ConfigDict(
        from_attributes=True,
        str_strip_whitespace=True,
    )

    id: UUID
    tg_user_id: int = Field(..., gt=0)
    username: str | None = Field(default=None, max_length=64)
    first_name: str = Field(..., min_length=1, max_length=128)
    role: str | None = Field(default=None, max_length=32)

    @field_validator("username", "role", mode="before")
    @classmethod
    def _normalize_optional_fields(cls, v: object) -> object:
        return _normalize_optional_str(v)


class SessionResponse(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    access_token: str = Field(..., min_length=1)
    token_type: str = Field(default="bearer", min_length=1, max_length=32)
    expires_in: int = Field(..., gt=0)
    user: UserProfileResponse
