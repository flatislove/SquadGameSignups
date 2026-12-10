from __future__ import annotations

from urllib.parse import urlparse
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _normalize_optional_str(value: object) -> object:
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


def _validate_map_link(value: str | None) -> str | None:
    if value is None:
        return None
    parsed = urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("map_link must be a valid http or https URL")
    return value


class VenueCreateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(..., min_length=1, max_length=160)
    map_link: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @field_validator("map_link", mode="before")
    @classmethod
    def _normalize_link(cls, v: object) -> object:
        return _normalize_optional_str(v)

    @field_validator("map_link")
    @classmethod
    def _check_link_scheme(cls, v: str | None) -> str | None:
        return _validate_map_link(v)


class VenueUpdateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=160)
    map_link: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @field_validator("map_link", mode="before")
    @classmethod
    def _normalize_link(cls, v: object) -> object:
        return _normalize_optional_str(v)

    @field_validator("map_link")
    @classmethod
    def _check_link_scheme(cls, v: str | None) -> str | None:
        return _validate_map_link(v)


class VenueResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    community_id: UUID
    name: str
    map_link: str | None = None
