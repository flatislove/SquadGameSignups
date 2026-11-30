from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class BalancerPlayerIn(BaseModel):
    player_id: str
    name: str
    gender: Literal["male", "female", "unknown"] = "unknown"
    mu: float = 25.0
    sigma: float = 8.333


class LineupSplitRequest(BaseModel):
    game_id: str
    group_id: str | None = None
    teams_count: int = Field(default=3, ge=2, le=8)
    team_size: int = Field(default=6, ge=1, le=12)
    balanced_gender: bool = False
    together_groups: list[list[str]] = Field(default_factory=list)
    apart_pairs: list[list[str]] = Field(default_factory=list)
    team_names: list[str] = Field(default_factory=list)
    unassigned_player_ids: list[str] = Field(default_factory=list)
    players: list[BalancerPlayerIn] | None = None
    variants_count: int = Field(default=5, ge=1, le=5)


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


class GroupActivityUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    default_weight: float | None = None
    sort_order: int | None = None
    is_active: bool | None = None


class DayActivityRecordCreate(BaseModel):
    game_id: str
    match_id: str | None = None
    player_id: str
    activity_id: str
    weight: float | None = None
    notes: str | None = None


class DayActivityRecordUpdate(BaseModel):
    activity_id: str | None = None
    player_id: str | None = None
    weight: float | None = None
    notes: str | None = None