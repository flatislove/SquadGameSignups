from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from backend.app.domains.games.models import GameStatus


class GameCreateRequest(BaseModel):
    community_id: uuid.UUID
    title: str = Field(..., min_length=1, max_length=160)
    starts_at: datetime
    max_players: int = Field(default=18, ge=3, le=30)
    points_to_win: int = Field(default=18, ge=1, le=50)
    payment_recipient: str | None = Field(default=None, max_length=256)


class GameUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    starts_at: datetime | None = None
    payment_recipient: str | None = Field(default=None, max_length=256)
    status: GameStatus | None = None


class GameSignupResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    game_id: uuid.UUID
    user_id: uuid.UUID
    team_index: int | None = None
    signed_up_at: datetime


class GameResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    community_id: uuid.UUID
    title: str
    starts_at: datetime
    max_players: int
    points_to_win: int
    allow_substitutions: bool
    allow_player_bench_exclusion: bool
    payment_recipient: str | None = None
    status: GameStatus
    balanced_teams: list[list[uuid.UUID]] | None = None
    signups_count: int = 0
    created_at: datetime


class SetResultRequest(BaseModel):
    team_a_user_ids: list[uuid.UUID] = Field(..., min_length=1)
    team_b_user_ids: list[uuid.UUID] = Field(..., min_length=1)
    score_a: int = Field(..., ge=0)
    score_b: int = Field(..., ge=0)