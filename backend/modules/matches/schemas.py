from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class TeamCreateSchema(BaseModel):
    game_id: str
    name: str = Field(min_length=1, max_length=120)


class LineupAssignSchema(BaseModel):
    game_id: str
    team_id: str | None = None
    player_id: str


class MatchCreateSchema(BaseModel):
    game_id: str
    team_a_id: str
    team_b_id: str
    match_order: int = Field(default=1, gt=0)
    set_number: int = Field(default=1, gt=0)
    show_score_on_screen: bool = True


class MatchUpdateSchema(BaseModel):
    team_a_id: str | None = None
    team_b_id: str | None = None
    match_order: int | None = Field(default=None, gt=0)
    set_number: int | None = Field(default=None, gt=0)
    team_a_score: int | None = Field(default=None, ge=0)
    team_b_score: int | None = Field(default=None, ge=0)
    match_status: Literal["pending", "scheduled", "live", "finished"] | None = None
    show_score_on_screen: bool | None = None


class MatchScoreUpdateSchema(BaseModel):
    team_a_score: int = Field(ge=0)
    team_b_score: int = Field(ge=0)
    match_status: Literal["pending", "scheduled", "live", "finished"] | None = None
    show_score_on_screen: bool | None = None


class SubstitutionCreateSchema(BaseModel):
    game_id: str
    match_id: str
    team_id: str
    set_number: int = Field(default=1, gt=0)
    outgoing_player_id: str
    incoming_player_id: str
    played_full_set: bool = False
    credit_player_id: str | None = None


class ActionLogCreateSchema(BaseModel):
    game_id: str
    match_id: str | None = None
    action_id: str
    player_id: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)


class ActionLogUpdateSchema(BaseModel):
    match_id: str | None = None
    action_id: str | None = None
    player_id: str | None = None
    details: dict[str, Any] | None = None