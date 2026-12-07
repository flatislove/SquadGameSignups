from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class CommunityActionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    community_id: UUID
    title: str
    points: float
    created_at: datetime


class CommunityActionCreate(BaseModel):
    community_id: UUID
    title: str = Field(..., min_length=1, max_length=255)
    points: float = Field(default=0.0)


class CommunityActionUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    points: float | None = Field(default=None)