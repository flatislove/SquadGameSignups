from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
import json
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MatchStatusValue = Literal["pending", "scheduled", "live", "finished"]
PlayerGender = Literal["male", "female", "unknown"]

_ALLOWED_MATCH_STATUSES = frozenset({"pending", "scheduled", "live", "finished"})
_ALLOWED_GENDERS = frozenset({"male", "female", "unknown"})


def _normalize_match_status(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned in _ALLOWED_MATCH_STATUSES:
            return cleaned
    return value


def _normalize_gender(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned in _ALLOWED_GENDERS:
            return cleaned
    return value


def _normalize_username(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        cleaned = value.strip().lstrip("@").strip()
        return cleaned or None
    return value


def _validate_non_blank_name(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name must not be blank")
        return cleaned
    return value


def _coerce_details_dict(value: object) -> object:
    if value is None:
        return {}
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
            return parsed if isinstance(parsed, dict) else {}
        except (TypeError, ValueError):
            return {}
    return value


class GameSummaryItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    community_id: UUID
    preset_id: UUID | None = None
    title: str
    game_date: date
    start_time: time
    end_time: time
    player_limit: int = Field(default=18, ge=1)
    entry_fee: Decimal = Field(default=Decimal("0.00"), ge=0)
    organizer_name: str = ""
    payment_details: str = ""
    status: str
    confirmed_count: int = Field(default=0, ge=0)
    reserve_count: int = Field(default=0, ge=0)
    announcement_status: str | None = None


class SignedUpPlayerItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    signup_id: UUID
    player_id: UUID
    name: str
    telegram_username: str | None = None
    gender: PlayerGender = "unknown"
    signup_status: str
    payment_status: str

    @field_validator("gender", mode="before")
    @classmethod
    def _coerce_gender(cls, value: object) -> object:
        return _normalize_gender(value) or "unknown"

    @field_validator("telegram_username", mode="before")
    @classmethod
    def _coerce_username(cls, value: object) -> object:
        return _normalize_username(value)


class CommunityActionItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    community_id: UUID
    title: str
    points: float


class GameTeamItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    game_id: UUID
    name: str
    player_ids: list[UUID] = Field(default_factory=list)


class GameMatchItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    game_id: UUID
    team_a_id: UUID
    team_b_id: UUID
    match_order: int = Field(default=1, ge=1)
    team_a_score: int = Field(default=0, ge=0)
    team_b_score: int = Field(default=0, ge=0)
    match_status: str
    finished_at: datetime | None = None


class SubstitutionItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    game_id: UUID
    match_id: UUID
    team_id: UUID
    outgoing_player_id: UUID
    incoming_player_id: UUID
    played_full_set: bool
    credit_player_id: UUID
    created_at: datetime


class ActionLogItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    game_id: UUID
    match_id: UUID | None = None
    action_id: UUID
    action_title: str = ""
    points: float = 0.0
    player_id: UUID | None = None
    player_name: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime

    @field_validator("details", mode="before")
    @classmethod
    def _default_details(cls, value: object) -> object:
        return _coerce_details_dict(value)


class ScoreboardInfo(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    enabled: bool = False
    scoreboard_id: UUID | None = None
    name: str | None = None
    version: int = Field(default=0, ge=0)


class MatchWorkspaceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    game_id: UUID
    community_id: UUID
    title: str
    game_date: date
    start_time: time
    end_time: time
    status: str
    scoreboard: ScoreboardInfo
    signups: list[SignedUpPlayerItem] = Field(default_factory=list)
    actions: list[CommunityActionItem] = Field(default_factory=list)
    teams: list[GameTeamItem] = Field(default_factory=list)
    matches: list[GameMatchItem] = Field(default_factory=list)
    substitutions: list[SubstitutionItem] = Field(default_factory=list)
    action_logs: list[ActionLogItem] = Field(default_factory=list)


class RosterTeamInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id: UUID | None = None
    name: str = Field(..., min_length=1, max_length=64)
    player_ids: list[UUID] = Field(default_factory=list)

    @field_validator("name", mode="before")
    @classmethod
    def _validate_name(cls, value: object) -> object:
        return _validate_non_blank_name(value)

    @field_validator("player_ids", mode="after")
    @classmethod
    def _dedupe_players(cls, value: list[UUID]) -> list[UUID]:
        seen: set[UUID] = set()
        unique: list[UUID] = []
        for player_id in value:
            if player_id not in seen:
                seen.add(player_id)
                unique.append(player_id)
        return unique


class UpdateRostersRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    teams: list[RosterTeamInput] = Field(..., min_length=2)


class UpsertMatchResultRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    match_id: UUID | None = None
    team_a_id: UUID
    team_b_id: UUID
    match_order: int = Field(default=1, ge=1)
    team_a_score: int = Field(default=0, ge=0)
    team_b_score: int = Field(default=0, ge=0)
    match_status: MatchStatusValue = "finished"

    @field_validator("match_status", mode="before")
    @classmethod
    def _validate_status(cls, value: object) -> object:
        return _normalize_match_status(value)

    @model_validator(mode="after")
    def _validate_distinct_teams(self) -> UpsertMatchResultRequest:
        if self.team_a_id == self.team_b_id:
            raise ValueError("team_a_id and team_b_id must be different")
        return self


class CreateSubstitutionRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    match_id: UUID | None = None
    match_order: int = Field(default=1, ge=1)
    team_id: UUID
    outgoing_player_id: UUID
    incoming_player_id: UUID
    played_full_set: bool = False
    credit_player_id: UUID | None = None

    @model_validator(mode="after")
    def _validate_players(self) -> CreateSubstitutionRequest:
        if self.outgoing_player_id == self.incoming_player_id:
            raise ValueError("outgoing_player_id and incoming_player_id must differ")
        if (
            self.credit_player_id is not None
            and self.credit_player_id not in (self.outgoing_player_id, self.incoming_player_id)
        ):
            raise ValueError("credit_player_id must match outgoing_player_id or incoming_player_id")
        return self


class RecordActionRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    match_id: UUID | None = None
    action_id: UUID
    player_id: UUID | None = None
    increment_score_team_id: UUID | None = None
    details: dict[str, Any] = Field(default_factory=dict)

    @field_validator("details", mode="before")
    @classmethod
    def _default_details(cls, value: object) -> object:
        return _coerce_details_dict(value)
