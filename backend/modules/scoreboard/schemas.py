from __future__ import annotations

from pydantic import BaseModel, Field


class ScoreboardRegisterSchema(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    device_key: str = Field(min_length=4, max_length=256)
    active_game_id: str | None = None


class ScoreboardBindSchema(BaseModel):
    scoreboard_id: str
    game_id: str


class ScoreboardHeartbeatSchema(BaseModel):
    scoreboard_id: str