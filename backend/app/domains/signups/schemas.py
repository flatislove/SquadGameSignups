from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator

from backend.app.domains.communities.models import CommunityRole
from backend.app.domains.games.models import PaymentStatus, SignupStatus
from backend.app.domains.signups.models import SignupKind

_PAYMENT_STATUS_VALUES = frozenset(item.value for item in PaymentStatus)
_SIGNUP_STATUS_VALUES = frozenset(item.value for item in SignupStatus)
_SIGNUP_KIND_VALUES = frozenset(item.value for item in SignupKind)
_PAID_LIKE_STATUSES = frozenset(
    item.value
    for item in PaymentStatus
    if item.name in {"APPROVED", "WAIVED", "DEPOSIT"}
)


def _ensure_finite_decimal(value: Decimal, field_name: str) -> None:
    if not value.is_finite():
        raise ValueError(f"{field_name} must be a finite number")


class ParticipantSignupRequest(BaseModel):
    voluntary_reserve: bool = False


class AdminAddPlayerSignupRequest(BaseModel):
    player_id: UUID
    signup_kind: SignupKind = SignupKind.MEMBER
    signup_status: SignupStatus | None = None
    assign_wildcard: bool = False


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


class PromotionSkipRequest(BaseModel):
    skip_next_promotion: bool


class PaymentStatusChangeRequest(BaseModel):
    payment_status: PaymentStatus
    payment_due_at: datetime | None = None
    clear_due_at: bool = False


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
    wildcard_slots: int = Field(default=0, ge=0, le=99)
    signups_count: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def _validate_values(self) -> SignupGroupGame:
        _ensure_finite_decimal(self.entry_fee, "entry_fee")
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        if self.wildcard_slots >= self.player_limit:
            raise ValueError("wildcard_slots must be less than player_limit")
        return self

    @computed_field
    @property
    def open_main_slots(self) -> int:
        return max(0, self.player_limit - self.wildcard_slots)


class SignupParticipant(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    player_id: UUID
    tg_user_id: int = Field(..., ge=0)
    player_name: str = Field(..., min_length=1, max_length=255)
    signup_kind: SignupKind = SignupKind.MEMBER
    signup_status: SignupStatus = SignupStatus.CONFIRMED
    payment_status: PaymentStatus = PaymentStatus.UNPAID
    is_paid: bool = False
    is_voluntary_reserve: bool = False
    skip_next_promotion: bool = False
    suggested_by_player_id: UUID | None = None
    payment_due_at: datetime | None = None
    promo_response_due_at: datetime | None = None
    queued_at: datetime
    promoted_at: datetime | None = None
    created_at: datetime

    @field_validator("signup_kind", mode="before")
    @classmethod
    def _coerce_signup_kind(cls, value: object) -> object:
        if value is None:
            return SignupKind.MEMBER
        if isinstance(value, SignupKind):
            return value
        cleaned = str(value).strip().lower()
        if cleaned in _SIGNUP_KIND_VALUES:
            return SignupKind(cleaned)
        raise ValueError(f"Unsupported signup_kind: {value!r}")

    @field_validator("signup_status", mode="before")
    @classmethod
    def _coerce_signup_status(cls, value: object) -> object:
        if value is None:
            return SignupStatus.CONFIRMED
        if isinstance(value, SignupStatus):
            return value
        cleaned = str(value).strip().lower()
        if cleaned in _SIGNUP_STATUS_VALUES:
            return SignupStatus(cleaned)
        raise ValueError(f"Unsupported signup_status: {value!r}")

    @field_validator("payment_status", mode="before")
    @classmethod
    def _coerce_payment_status(cls, value: object) -> object:
        if value is None:
            return PaymentStatus.UNPAID
        if isinstance(value, PaymentStatus):
            return value
        cleaned = str(value).strip().lower()
        if cleaned in _PAYMENT_STATUS_VALUES:
            return PaymentStatus(cleaned)
        raise ValueError(f"Unsupported payment_status: {value!r}")

    @model_validator(mode="after")
    def _sync_paid_flag(self) -> SignupParticipant:
        if self.payment_status.value in _PAID_LIKE_STATUSES:
            self.is_paid = True
        elif self.is_paid and self.payment_status == PaymentStatus.UNPAID:
            self.payment_status = PaymentStatus.APPROVED
        return self

    @computed_field
    @property
    def is_suggested(self) -> bool:
        return (
            self.signup_status == SignupStatus.SUGGESTED
            or self.signup_kind == SignupKind.GUEST_PLUS_ONE
        )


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
