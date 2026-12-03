from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class GroupUpsertSchema(BaseModel):
    chat_id: int
    title: str = Field(min_length=1, max_length=255)
    owner_id: int | None = None
    settings: dict[str, Any] = Field(default_factory=lambda: {"use_scoreboard": False})


class VenueCreateSchema(BaseModel):
    chat_id: int | None = None
    name: str = Field(min_length=1, max_length=255)
    map_link: str = ""


class VenueUpdateSchema(BaseModel):
    chat_id: int | None = None
    name: str | None = Field(default=None, min_length=1, max_length=255)
    map_link: str | None = None