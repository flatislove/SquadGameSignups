from __future__ import annotations

import math
from typing import Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator


class _ReportBaseSchema(BaseModel):
    model_config = ConfigDict(
        from_attributes=True,
        str_strip_whitespace=True,
        ser_json_inf_nan="constants",
    )


def _normalize_username(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        cleaned = value.strip().lstrip("@").strip()
        return cleaned or None
    return value


def _normalize_optional_str(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned or None
    return value


def _ensure_finite_float(value: object, field_name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{field_name} должно быть числом")
    parsed = float(value)
    if not math.isfinite(parsed):
        raise ValueError(f"{field_name} должно быть конечным числом")
    return parsed


class CommunityActionStatOut(_ReportBaseSchema):
    title: str
    count: int = Field(default=0, ge=0)


class PersonalReportStatsOut(_ReportBaseSchema):
    games_count: int = Field(default=0, ge=0)
    total_games: int = Field(default=0, ge=0)
    wins: int = Field(default=0, ge=0)
    losses: int = Field(default=0, ge=0)
    community_actions: List[CommunityActionStatOut] = Field(default_factory=list)
    win_rate: float = Field(default=0.0, ge=0.0, le=100.0)
    last_visit_date: Optional[str] = None

    @field_validator("win_rate", mode="before")
    @classmethod
    def _clean_win_rate(cls, v: object) -> float:
        return _ensure_finite_float(v, "win_rate")

    @field_validator("last_visit_date", mode="before")
    @classmethod
    def _clean_last_visit_date(cls, v: object) -> object:
        return _normalize_optional_str(v)


class ReportGameSummaryOut(_ReportBaseSchema):
    id: str
    title: str
    game_date: str
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    status: Optional[str] = None
    participated: bool = False

    @field_validator("start_time", "end_time", "status", mode="before")
    @classmethod
    def _clean_optional_fields(cls, v: object) -> object:
        return _normalize_optional_str(v)


class ReportsOverviewOut(_ReportBaseSchema):
    personal_stats: PersonalReportStatsOut
    games: List[ReportGameSummaryOut] = Field(default_factory=list)


class PlayerMatchActionRowOut(_ReportBaseSchema):
    player_id: str
    player_name: str
    username: Optional[str] = None
    team_id: str
    team_name: str
    action_breakdown: Dict[str, int] = Field(default_factory=dict)
    total_actions: int = Field(default=0, ge=0)
    points: int | float = 0

    @field_validator("username", mode="before")
    @classmethod
    def _clean_username(cls, v: object) -> object:
        return _normalize_username(v)

    @field_validator("action_breakdown", mode="before")
    @classmethod
    def _clean_action_breakdown(cls, v: object) -> Dict[str, int]:
        if not isinstance(v, dict):
            return {}
        cleaned: Dict[str, int] = {}
        for key, raw_count in v.items():
            if not isinstance(key, str):
                continue
            title = key.strip()
            if not title or isinstance(raw_count, bool):
                continue
            try:
                cleaned[title] = int(raw_count)
            except (TypeError, ValueError):
                continue
        return cleaned

    @field_validator("points", mode="before")
    @classmethod
    def _clean_points(cls, v: object) -> int | float:
        if isinstance(v, bool):
            return 0
        if isinstance(v, int):
            return v
        if isinstance(v, float):
            return _ensure_finite_float(v, "points")
        return v


class TeamRosterMemberOut(_ReportBaseSchema):
    id: str
    name: str
    username: Optional[str] = None

    @field_validator("username", mode="before")
    @classmethod
    def _clean_username(cls, v: object) -> object:
        return _normalize_username(v)


class DayTeamStandingRowOut(_ReportBaseSchema):
    team_id: str
    team_name: str
    rank: int = Field(..., ge=1)
    played: int = Field(default=0, ge=0)
    wins: int = Field(default=0, ge=0)
    losses: int = Field(default=0, ge=0)
    points_for: int = Field(default=0, ge=0)
    points_against: int = Field(default=0, ge=0)
    points: int = Field(default=0, ge=0)
    roster: List[TeamRosterMemberOut] = Field(default_factory=list)


class GameReportDetailsOut(_ReportBaseSchema):
    game_id: str
    game_title: str
    game_date: str
    action_columns: List[str] = Field(default_factory=list)
    player_rows: List[PlayerMatchActionRowOut] = Field(default_factory=list)
    standings: List[DayTeamStandingRowOut] = Field(default_factory=list)
