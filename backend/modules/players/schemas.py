from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class PlayerCreateSchema(BaseModel):
    chat_id: int | None = None
    telegram_id: int | None = None
    telegram_username: str | None = None
    name: str = Field(min_length=1, max_length=120)
    gender: Literal["male", "female", "unknown"] = "unknown"


class PlayerUpdateSchema(BaseModel):
    chat_id: int | None = None
    telegram_id: int | None = None
    telegram_username: str | None = None
    name: str | None = Field(default=None, min_length=1, max_length=120)
    gender: Literal["male", "female", "unknown"] | None = None
    is_active: bool | None = None