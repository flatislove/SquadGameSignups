from __future__ import annotations

from datetime import datetime
import math
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class _ActionBaseSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)


def _normalize_title_value(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, str):
        return " ".join(value.strip().split())
    return value


def _normalize_points_value(value: Any, *, allow_none: bool = False) -> Any:
    if value is None:
        return None if allow_none else 0.0
    if isinstance(value, bool):
        raise ValueError("points must be a number, not bool")
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return value
    if not math.isfinite(parsed):
        raise ValueError("points must be a finite number")
    return round(parsed, 4)


class CommunityActionResponse(_ActionBaseSchema):
    id: UUID
    community_id: UUID
    title: str = Field(..., min_length=1, max_length=255)
    points: float
    created_at: datetime

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, value: Any) -> Any:
        return _normalize_title_value(value)

    @field_validator("points", mode="before")
    @classmethod
    def _clean_points(cls, value: Any) -> Any:
        return _normalize_points_value(value, allow_none=False)


class CommunityActionCreate(_ActionBaseSchema):
    community_id: UUID
    title: str = Field(..., min_length=1, max_length=255)
    points: float = Field(default=0.0)

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, value: Any) -> Any:
        return _normalize_title_value(value)

    @field_validator("points", mode="before")
    @classmethod
    def _clean_points(cls, value: Any) -> Any:
        return _normalize_points_value(value, allow_none=False)


class CommunityActionUpdate(_ActionBaseSchema):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    points: float | None = Field(default=None)

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, value: Any) -> Any:
        return _normalize_title_value(value)

    @field_validator("points", mode="before")
    @classmethod
    def _clean_points(cls, value: Any) -> Any:
        return _normalize_points_value(value, allow_none=True)
