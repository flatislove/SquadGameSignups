from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class PersonalReportResponse(BaseModel):
    chat_id: int | None = None
    user_id: int
    visits_count: int = 0
    win_rate: float | None = None
    last_visit_date: str | None = None


class GameReportResponse(BaseModel):
    game_id: str
    chat_id: int | None = None
    players: list[dict[str, Any]] = Field(default_factory=list)
    matches: list[dict[str, Any]] = Field(default_factory=list)
    summary: dict[str, Any] = Field(default_factory=dict)