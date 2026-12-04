from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class GroupSettingsSchema(BaseModel):
    use_scoreboard: bool = False
    spots_count: int = Field(default=18, ge=1, le=200)
    base_price: float = Field(default=0, ge=0)
    start_time: str | None = Field(default=None, max_length=32)
    end_time: str | None = Field(default=None, max_length=32)
    venue_id: str | None = Field(default=None, max_length=128)
    organizer: str = Field(default="", max_length=255)
    requisites: str = Field(default="", max_length=1000)


class GroupSettingsUpdateSchema(BaseModel):
    settings: dict[str, Any] = Field(default_factory=dict)
    replace: bool = False
    title: str | None = Field(default=None, min_length=1, max_length=255)


class GroupUpsertSchema(BaseModel):
    chat_id: int
    title: str = Field(min_length=1, max_length=255)
    owner_id: int | None = None
    settings: dict[str, Any] = Field(default_factory=lambda: GroupSettingsSchema().model_dump())


class VenueCreateSchema(BaseModel):
    chat_id: int | None = None
    name: str = Field(min_length=1, max_length=255)
    map_link: str = ""


class VenueUpdateSchema(BaseModel):
    chat_id: int | None = None
    name: str | None = Field(default=None, min_length=1, max_length=255)
    map_link: str | None = None


class ActivityCreateSchema(BaseModel):
    chat_id: int | None = None
    title: str = Field(min_length=1, max_length=255)
    points: float = 1.0


class ActivityUpdateSchema(BaseModel):
    chat_id: int | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    points: float | None = None
    is_active: bool | None = None
    archived: bool | None = None