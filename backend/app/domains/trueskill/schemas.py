from __future__ import annotations

from datetime import datetime
import math
from typing import Any
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator


class _TrueSkillBaseSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)


def _validate_finite_positive(value: Any, field_name: str) -> float:
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a number, not bool")
    parsed = float(value)
    if not math.isfinite(parsed) or parsed <= 0.0:
        raise ValueError(f"{field_name} must be a finite positive number")
    return parsed


def _validate_finite_float(value: Any, field_name: str) -> float:
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a number, not bool")
    parsed = float(value)
    if not math.isfinite(parsed):
        raise ValueError(f"{field_name} must be a finite number")
    return parsed


def _deduplicate_uuid_list(values: list[uuid.UUID]) -> list[uuid.UUID]:
    seen: set[uuid.UUID] = set()
    result: list[uuid.UUID] = []
    for item in values:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return result


class RatingPlayer(_TrueSkillBaseSchema):
    user_id: uuid.UUID
    mu: float = Field(default=25.0, gt=0.0)
    sigma: float = Field(default=8.333, gt=0.0)

    @field_validator("mu", mode="before")
    @classmethod
    def _check_mu(cls, value: Any) -> float:
        return _validate_finite_positive(value, "mu")

    @field_validator("sigma", mode="before")
    @classmethod
    def _check_sigma(cls, value: Any) -> float:
        return _validate_finite_positive(value, "sigma")

    @property
    def conservative_rating(self) -> float:
        return self.mu - 3.0 * self.sigma


class TeamBalanceResult(_TrueSkillBaseSchema):
    teams: list[list[uuid.UUID]] = Field(default_factory=list)
    team_ratings: list[float] = Field(default_factory=list)
    rating_spread: float = Field(default=0.0, ge=0.0)

    @field_validator("team_ratings", mode="before")
    @classmethod
    def _check_team_ratings(cls, value: Any) -> list[float]:
        if value is None:
            return []
        return [_validate_finite_float(item, "team_ratings item") for item in value]

    @field_validator("rating_spread", mode="before")
    @classmethod
    def _check_rating_spread(cls, value: Any) -> float:
        parsed = _validate_finite_float(value, "rating_spread")
        return max(0.0, parsed)


class SetMatchOutcome(_TrueSkillBaseSchema):
    team_a_user_ids: list[uuid.UUID] = Field(default_factory=list)
    team_b_user_ids: list[uuid.UUID] = Field(default_factory=list)
    score_a: int = Field(..., ge=0)
    score_b: int = Field(..., ge=0)

    @field_validator("team_a_user_ids", "team_b_user_ids", mode="after")
    @classmethod
    def _dedup_players(cls, value: list[uuid.UUID]) -> list[uuid.UUID]:
        return _deduplicate_uuid_list(value)


class UpdatedRating(_TrueSkillBaseSchema):
    user_id: uuid.UUID
    mu: float
    sigma: float
    delta_mu: float

    @field_validator("mu", "sigma", "delta_mu", mode="before")
    @classmethod
    def _check_finite_fields(cls, value: Any, info: Any) -> float:
        field_label = getattr(info, "field_name", "rating")
        return _validate_finite_float(value, field_label)

    @property
    def conservative_rating(self) -> float:
        return round(self.mu - 3.0 * self.sigma, 4)


class GameRatingRecalculateRequest(_TrueSkillBaseSchema):
    outcomes: list[SetMatchOutcome] = Field(default_factory=list)
    reset_before_replay: bool = False
    matched_at: datetime | None = None
