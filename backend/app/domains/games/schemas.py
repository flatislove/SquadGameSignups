from __future__ import annotations

import uuid
from datetime import date, datetime, time, timezone
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, computed_field, model_validator

from backend.app.domains.games.models import GameStatus, PaymentStatus, SignupStatus


class GameCreateRequest(BaseModel):
    community_id: uuid.UUID
    title: str = Field(..., min_length=1, max_length=160)
    venue_id: uuid.UUID | None = None
    game_date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    entry_fee: Decimal = Field(default=Decimal("0.00"), ge=0)
    player_limit: int | None = Field(default=None, ge=1, le=100)
    organizer_name: str | None = Field(default=None, max_length=120)
    payment_details: str | None = Field(default=None, max_length=256)

    # Совместимость со старым контрактом
    starts_at: datetime | None = None
    max_players: int | None = Field(default=None, ge=1, le=100)
    points_to_win: int = Field(default=18, ge=1, le=50)
    payment_recipient: str | None = Field(default=None, max_length=256)

    @model_validator(mode="after")
    def validate_times(self) -> GameCreateRequest:
        if self.start_time and self.end_time and self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class GameUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    venue_id: uuid.UUID | None = None
    game_date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    entry_fee: Decimal | None = Field(default=None, ge=0)
    player_limit: int | None = Field(default=None, ge=1, le=100)
    organizer_name: str | None = Field(default=None, max_length=120)
    payment_details: str | None = Field(default=None, max_length=256)
    status: GameStatus | None = None

    # Совместимость со старым контрактом
    starts_at: datetime | None = None
    payment_recipient: str | None = Field(default=None, max_length=256)

    @model_validator(mode="after")
    def validate_times(self) -> GameUpdateRequest:
        if self.start_time and self.end_time and self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class GameSignupResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    game_id: uuid.UUID
    community_id: uuid.UUID
    player_id: uuid.UUID
    signup_status: SignupStatus | str = SignupStatus.CONFIRMED.value
    payment_status: PaymentStatus | str = PaymentStatus.UNPAID.value
    receipt_link: str | None = None
    created_at: datetime
    updated_at: datetime | None = None


class GameResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    community_id: uuid.UUID
    venue_id: uuid.UUID | None = None
    title: str = ""
    game_date: date
    start_time: time
    end_time: time
    entry_fee: Decimal = Decimal("0.00")
    player_limit: int = 18
    organizer_name: str = ""
    payment_details: str = ""
    status: GameStatus | str = GameStatus.OPEN.value
    is_editing_closed: bool = False
    rating_recalculated: bool = False
    signups_count: int = 0
    created_at: datetime
    finished_at: datetime | None = None
    closed_at: datetime | None = None

    @computed_field
    @property
    def starts_at(self) -> datetime:
        return datetime.combine(self.game_date, self.start_time, tzinfo=timezone.utc)

    @computed_field
    @property
    def max_players(self) -> int:
        return self.player_limit

    @computed_field
    @property
    def points_to_win(self) -> int:
        return 18

    @computed_field
    @property
    def payment_recipient(self) -> str | None:
        return self.payment_details or None


class SetResultRequest(BaseModel):
    team_a_user_ids: list[uuid.UUID] = Field(..., min_length=1)
    team_b_user_ids: list[uuid.UUID] = Field(..., min_length=1)
    score_a: int = Field(..., ge=0)
    score_b: int = Field(..., ge=0)