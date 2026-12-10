from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class TelegramAuthRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    init_data: str = Field(..., min_length=1, alias="initData")


class ApplyCommunityRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    community_id: UUID = Field(..., alias="communityId")
    init_data: str | None = Field(default=None, alias="initData")


class UserProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tg_user_id: int
    username: str | None = None
    first_name: str
    role: str | None = None


class SessionResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserProfileResponse
