from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class ParticipantCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    tg_user_id: int = Field(..., gt=0)


class ParticipantUpdateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    tg_user_id: int = Field(..., gt=0)


class ParticipantResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    community_id: int
    tg_user_id: int
    name: str