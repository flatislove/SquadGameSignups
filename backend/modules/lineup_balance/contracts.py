from __future__ import annotations

import math
from typing import Any, Literal
from pydantic import BaseModel, Field, field_validator


def _ensure_finite_float(value: Any, field_label: str) -> float:
    if isinstance(value, bool):
        raise ValueError(f"{field_label} must be a number, not boolean")
    num = float(value)
    if not math.isfinite(num):
        raise ValueError(f"{field_label} must be a finite number")
    return num


class BalancerPlayerIn(BaseModel):
    player_id: str = Field(min_length=1, max_length=128)
    name: str = Field(min_length=1, max_length=200)
    gender: Literal["male", "female", "unknown"] = "unknown"
    mu: float = 25.0
    sigma: float = 8.333

    @field_validator("player_id", "name")
    @classmethod
    def _strip_required_str(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Field must not be blank")
        return cleaned

    @field_validator("mu", "sigma")
    @classmethod
    def _validate_rating_floats(cls, v: float, info) -> float:
        num = _ensure_finite_float(v, info.field_name)
        if info.field_name == "sigma" and num <= 0:
            raise ValueError("sigma must be positive")
        return num


class LineupSplitRequest(BaseModel):
    game_id: str = Field(min_length=1, max_length=128)
    group_id: str | None = Field(default=None, max_length=128)
    teams_count: int = Field(default=3, ge=2, le=8)
    team_size: int = Field(default=6, ge=1, le=12)
    balanced_gender: bool = False
    together_groups: list[list[str]] = Field(default_factory=list)
    apart_pairs: list[list[str]] = Field(default_factory=list)
    team_names: list[str] = Field(default_factory=list)
    unassigned_player_ids: list[str] = Field(default_factory=list)
    players: list[BalancerPlayerIn] | None = None
    variants_count: int = Field(default=5, ge=1, le=5)

    @field_validator("game_id")
    @classmethod
    def _validate_game_id(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("game_id must not be blank")
        return cleaned


class BalancedTeamOut(BaseModel):
    slot_index: int
    name: str
    player_ids: list[str]
    avg_mu: float
    sum_mu: float
    avg_sigma: float
    gender_counts: dict[str, int]


class LineupVariantMetrics(BaseModel):
    mu_spread: float
    avg_sigma: float
    together_satisfied: int
    together_total: int
    apart_satisfied: int
    apart_total: int
    gender_balanced: bool
    score: float


class LineupVariantOut(BaseModel):
    variant_id: int
    label: str
    teams: list[BalancedTeamOut]
    metrics: LineupVariantMetrics


class LineupSplitResponse(BaseModel):
    success: bool = True
    variants: list[LineupVariantOut]


class GroupActivityCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    default_weight: float = 1.0
    sort_order: int = 0

    @field_validator("title")
    @classmethod
    def _validate_title(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("title must not be blank")
        return cleaned

    @field_validator("default_weight")
    @classmethod
    def _validate_default_weight(cls, v: float) -> float:
        return _ensure_finite_float(v, "default_weight")


class GroupActivityUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    default_weight: float | None = None
    sort_order: int | None = None
    is_active: bool | None = None

    @field_validator("title")
    @classmethod
    def _validate_optional_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("title must not be blank")
        return cleaned

    @field_validator("default_weight")
    @classmethod
    def _validate_optional_weight(cls, v: float | None) -> float | None:
        if v is None:
            return None
        return _ensure_finite_float(v, "default_weight")


class DayActivityRecordCreate(BaseModel):
    game_id: str = Field(min_length=1, max_length=128)
    match_id: str | None = Field(default=None, max_length=128)
    player_id: str = Field(min_length=1, max_length=128)
    activity_id: str = Field(min_length=1, max_length=128)
    weight: float | None = None
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("game_id", "player_id", "activity_id")
    @classmethod
    def _validate_required_ids(cls, v: str, info) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError(f"{info.field_name} must not be blank")
        return cleaned

    @field_validator("weight")
    @classmethod
    def _validate_weight(cls, v: float | None) -> float | None:
        if v is None:
            return None
        return _ensure_finite_float(v, "weight")


class DayActivityRecordUpdate(BaseModel):
    activity_id: str | None = Field(default=None, min_length=1, max_length=128)
    player_id: str | None = Field(default=None, min_length=1, max_length=128)
    weight: float | None = None
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("activity_id", "player_id")
    @classmethod
    def _validate_optional_ids(cls, v: str | None, info) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError(f"{info.field_name} must not be blank")
        return cleaned

    @field_validator("weight")
    @classmethod
    def _validate_optional_weight(cls, v: float | None) -> float | None:
        if v is None:
            return None
        return _ensure_finite_float(v, "weight")