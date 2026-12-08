from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

MatchStatusValue = Literal["pending", "scheduled", "live", "finished"]


class GameSummaryItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    community_id: UUID
    preset_id: UUID | None = None
    title: str
    game_date: date
    start_time: time
    end_time: time
    player_limit: int = 18
    entry_fee: Decimal = Decimal("0.00")
    organizer_name: str = ""
    payment_details: str = ""
    status: str
    confirmed_count: int = 0
    reserve_count: int = 0
    announcement_status: str | None = None


class SignedUpPlayerItem(BaseModel):
    signup_id: UUID
    player_id: UUID
    name: str
    telegram_username: str | None = None
    gender: str = "unknown"
    signup_status: str
    payment_status: str


class CommunityActionItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    community_id: UUID
    title: str
    points: float


class GameTeamItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    game_id: UUID
    name: str
    player_ids: list[UUID] = Field(default_factory=list)


class GameMatchItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    game_id: UUID
    team_a_id: UUID
    team_b_id: UUID
    match_order: int
    set_number: int
    team_a_score: int
    team_b_score: int
    match_status: str
    finished_at: datetime | None = None


class SubstitutionItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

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
    model_config = ConfigDict(from_attributes=True)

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


class ScoreboardInfo(BaseModel):
    enabled: bool = False
    scoreboard_id: UUID | None = None
    name: str | None = None
    version: int = 0


class MatchWorkspaceResponse(BaseModel):
    game_id: UUID
    community_id: UUID
    title: str
    game_date: date
    start_time: time
    end_time: time
    status: str
    scoreboard: ScoreboardInfo
    signups: list[SignedUpPlayerItem]
    actions: list[CommunityActionItem]
    teams: list[GameTeamItem]
    matches: list[GameMatchItem]
    substitutions: list[SubstitutionItem]
    action_logs: list[ActionLogItem]


class RosterTeamInput(BaseModel):
    id: UUID | None = None
    name: str = Field(..., min_length=1, max_length=64)
    player_ids: list[UUID] = Field(default_factory=list)


class UpdateRostersRequest(BaseModel):
    teams: list[RosterTeamInput] = Field(..., min_length=2)


class UpsertMatchResultRequest(BaseModel):
    match_id: UUID | None = None
    team_a_id: UUID
    team_b_id: UUID
    match_order: int = Field(default=1, ge=1)
    set_number: int = Field(default=1, ge=1)
    team_a_score: int = Field(default=0, ge=0)
    team_b_score: int = Field(default=0, ge=0)
    match_status: MatchStatusValue = "finished"


class CreateSubstitutionRequest(BaseModel):
    match_id: UUID | None = None
    match_order: int = Field(default=1, ge=1)
    team_id: UUID
    outgoing_player_id: UUID
    incoming_player_id: UUID
    played_full_set: bool = False
    credit_player_id: UUID | None = None


class RecordActionRequest(BaseModel):
    match_id: UUID | None = None
    action_id: UUID
    player_id: UUID | None = None
    increment_score_team_id: UUID | None = None
    details: dict[str, Any] = Field(default_factory=dict)