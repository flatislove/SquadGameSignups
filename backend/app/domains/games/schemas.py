from __future__ import annotations

import uuid
from datetime import date, datetime, time, timezone
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, computed_field, model_validator

from backend.app.domains.games.models import GameStatus, PaymentStatus, SignupStatus


def _ensure_finite_decimal(value: Decimal | None, field_name: str) -> None:
    if value is not None and not value.is_finite():
        raise ValueError(f"{field_name} must be a finite number")


class GameCreateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    community_id: uuid.UUID
    preset_id: uuid.UUID | None = None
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
    def normalize_and_validate(self) -> GameCreateRequest:
        _ensure_finite_decimal(self.entry_fee, "entry_fee")

        if not self.title:
            raise ValueError("title must not be empty")

        if self.starts_at is not None:
            dt_val = (
                self.starts_at.astimezone(timezone.utc)
                if self.starts_at.tzinfo is not None
                else self.starts_at
            )
            if self.game_date is None:
                self.game_date = dt_val.date()
            if self.start_time is None:
                self.start_time = dt_val.time().replace(tzinfo=None)

        if self.player_limit is None and self.max_players is not None:
            self.player_limit = self.max_players

        if not self.payment_details and self.payment_recipient:
            self.payment_details = self.payment_recipient

        if (
            self.start_time is not None
            and self.end_time is not None
            and self.end_time <= self.start_time
        ):
            raise ValueError("end_time must be after start_time")

        return self


class GameUpdateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    preset_id: uuid.UUID | None = None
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
    is_editing_closed: bool | None = None

    # Совместимость со старым контрактом
    starts_at: datetime | None = None
    payment_recipient: str | None = Field(default=None, max_length=256)

    @model_validator(mode="after")
    def normalize_and_validate(self) -> GameUpdateRequest:
        _ensure_finite_decimal(self.entry_fee, "entry_fee")

        if self.title is not None and not self.title:
            raise ValueError("title must not be empty")

        if self.starts_at is not None:
            dt_val = (
                self.starts_at.astimezone(timezone.utc)
                if self.starts_at.tzinfo is not None
                else self.starts_at
            )
            if self.game_date is None:
                self.game_date = dt_val.date()
            if self.start_time is None:
                self.start_time = dt_val.time().replace(tzinfo=None)

        if self.payment_details is None and self.payment_recipient is not None:
            self.payment_details = self.payment_recipient

        if (
            self.start_time is not None
            and self.end_time is not None
            and self.end_time <= self.start_time
        ):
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
    preset_id: uuid.UUID | None = None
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
    publish_at: datetime | None = None
    is_editing_closed: bool = False
    rating_recalculated: bool = False
    signups_count: int = 0
    created_at: datetime
    finished_at: datetime | None = None
    closed_at: datetime | None = None

    @computed_field
    @property
    def confirmed_count(self) -> int:
        return min(self.signups_count, self.player_limit)

    @computed_field
    @property
    def reserve_count(self) -> int:
        return max(0, self.signups_count - self.player_limit)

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

    @model_validator(mode="after")
    def validate_outcome(self) -> SetResultRequest:
        if set(self.team_a_user_ids) & set(self.team_b_user_ids):
            raise ValueError("team_a_user_ids and team_b_user_ids must not overlap")
        if self.score_a == self.score_b:
            raise ValueError("score_a and score_b must not be equal")
        return self
