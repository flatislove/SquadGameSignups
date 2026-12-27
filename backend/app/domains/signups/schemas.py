from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator

from backend.app.domains.communities.models import CommunityRole
from backend.app.domains.games.models import PaymentStatus, SignupStatus

_PAYMENT_STATUS_VALUES = frozenset(item.value for item in PaymentStatus)
_SIGNUP_STATUS_VALUES = frozenset(item.value for item in SignupStatus)


def _ensure_finite_decimal(value: Decimal, field_name: str) -> None:
    if not value.is_finite():
        raise ValueError(f"{field_name} must be a finite number")


class AdminAddPlayerSignupRequest(BaseModel):
    player_id: UUID


class SuggestPlayerSignupRequest(BaseModel):
    player_id: UUID | None = None
    player_name: str | None = Field(default=None, min_length=1, max_length=255)

    @model_validator(mode="after")
    def _validate_target(self) -> SuggestPlayerSignupRequest:
        cleaned_name = (self.player_name or "").strip()
        if self.player_id is None and not cleaned_name:
            raise ValueError("Either player_id or player_name must be provided")
        self.player_name = cleaned_name or None
        return self


class SignupStatusChangeRequest(BaseModel):
    signup_status: SignupStatus


class PaymentStatusChangeRequest(BaseModel):
    payment_status: PaymentStatus


class SignupGroupGame(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    title: str
    community_name: str
    venue_name: str
    game_date: date
    start_time: time
    end_time: time
    entry_fee: Decimal = Field(default=Decimal("0.00"), ge=0)
    organizer_name: str = ""
    payment_details: str = ""
    player_limit: int = Field(default=18, ge=1, le=100)
    signups_count: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def _validate_values(self) -> SignupGroupGame:
        _ensure_finite_decimal(self.entry_fee, "entry_fee")
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class SignupParticipant(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    player_id: UUID
    tg_user_id: int = Field(..., ge=0)
    player_name: str = Field(..., min_length=1, max_length=255)
    signup_status: SignupStatus | str = SignupStatus.CONFIRMED.value
    payment_status: PaymentStatus | str = PaymentStatus.UNPAID.value
    is_paid: bool = False
    suggested_by_player_id: UUID | None = None
    created_at: datetime

    @field_validator("signup_status", mode="before")
    @classmethod
    def _coerce_signup_status(cls, value: object) -> object:
        if value is None:
            return SignupStatus.CONFIRMED.value
        if isinstance(value, SignupStatus):
            return value
        cleaned = str(value).strip().lower()
        return SignupStatus(cleaned) if cleaned in _SIGNUP_STATUS_VALUES else cleaned

    @field_validator("payment_status", mode="before")
    @classmethod
    def _coerce_payment_status(cls, value: object) -> object:
        if value is None:
            return PaymentStatus.UNPAID.value
        if isinstance(value, PaymentStatus):
            return value
        cleaned = str(value).strip().lower()
        return PaymentStatus(cleaned) if cleaned in _PAYMENT_STATUS_VALUES else cleaned

    @model_validator(mode="after")
    def _sync_paid_flag(self) -> SignupParticipant:
        status_val = (
            self.payment_status.value
            if isinstance(self.payment_status, PaymentStatus)
            else str(self.payment_status).strip().lower()
        )
        if status_val == PaymentStatus.APPROVED.value:
            self.is_paid = True
        elif self.is_paid and status_val == PaymentStatus.UNPAID.value:
            self.payment_status = PaymentStatus.APPROVED.value
        return self

    @computed_field
    @property
    def is_suggested(self) -> bool:
        status_val = (
            self.signup_status.value
            if isinstance(self.signup_status, SignupStatus)
            else str(self.signup_status).strip().lower()
        )
        return status_val == "suggested" or self.suggested_by_player_id is not None


class SignupGamePagePayload(BaseModel):
    game: SignupGroupGame
    signups: list[SignupParticipant] = Field(default_factory=list)
    current_tg_user_id: int = Field(..., ge=0)
    current_player_role: CommunityRole | str | None = None

    @computed_field
    @property
    def is_manager(self) -> bool:
        role_value = (
            self.current_player_role.value
            if isinstance(self.current_player_role, CommunityRole)
            else str(self.current_player_role or "").strip().lower()
        )
        return role_value in {
            CommunityRole.CREATOR.value,
            CommunityRole.ADMINISTRATOR.value,
            "creator",
            "administrator",
            "admin",
            "owner",
        }
