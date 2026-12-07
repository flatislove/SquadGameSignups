from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class VenueCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    address: str | None = Field(default=None, max_length=300)


class VenueUpdateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    address: str | None = Field(default=None, max_length=300)


class VenueResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    community_id: int
    name: str
    address: str | None = None