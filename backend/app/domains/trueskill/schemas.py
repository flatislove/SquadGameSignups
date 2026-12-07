from __future__ import annotations

import uuid

from pydantic import BaseModel, Field


class RatingPlayer(BaseModel):
    user_id: uuid.UUID
    mu: float = Field(default=25.0, gt=0)
    sigma: float = Field(default=8.333, gt=0)

    @property
    def conservative_rating(self) -> float:
        return self.mu - 3.0 * self.sigma


class TeamBalanceResult(BaseModel):
    teams: list[list[uuid.UUID]]
    team_ratings: list[float]
    rating_spread: float


class SetMatchOutcome(BaseModel):
    team_a_user_ids: list[uuid.UUID]
    team_b_user_ids: list[uuid.UUID]
    score_a: int = Field(..., ge=0)
    score_b: int = Field(..., ge=0)


class UpdatedRating(BaseModel):
    user_id: uuid.UUID
    mu: float
    sigma: float
    delta_mu: float