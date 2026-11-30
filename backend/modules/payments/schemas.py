from __future__ import annotations

from datetime import datetime
from enum import Enum
import math
from typing import Any

from pydantic import BaseModel, Field, field_validator

DEFAULT_CURRENCY = "KZT"


def _ensure_finite_number(value: Any, field_name: str, *, allow_zero: bool = True, positive_only: bool = False) -> int | float:
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a number, not boolean")
    num = float(value)
    if not math.isfinite(num):
        raise ValueError(f"{field_name} must be a finite number")
    if positive_only and num <= 0:
        raise ValueError(f"{field_name} must be greater than 0")
    if not allow_zero and num == 0:
        raise ValueError(f"{field_name} must not be zero")
    if isinstance(value, int) and num.is_integer():
        return int(num)
    return round(num, 2) if isinstance(value, float) else num


class TransactionType(str, Enum):
    DEPOSIT = "deposit"
    GAME_CHARGE = "game_charge"
    REFUND = "refund"
    ADJUSTMENT = "adjustment"


class ValidationCode(str, Enum):
    VALIDATION_FAILED = "validation_failed"


class ValidationIssue(BaseModel):
    code: ValidationCode = ValidationCode.VALIDATION_FAILED
    message: str = "Чек отклонён"


class ParsedReceipt(BaseModel):
    receipt_id: str = Field(min_length=1, max_length=256)
    amount: int | float | None = None
    currency: str = Field(default=DEFAULT_CURRENCY, min_length=1, max_length=16)
    recipient: str | None = Field(default=None, max_length=256)
    sender: str | None = Field(default=None, max_length=256)
    receipt_number: str | None = Field(default=None, max_length=128)
    paid_at: datetime | None = None
    raw_text: str = ""

    @field_validator("amount")
    @classmethod
    def _validate_amount(cls, v: int | float | None) -> int | float | None:
        if v is None:
            return None
        return _ensure_finite_number(v, "amount")


class UnpaidPlayerItem(BaseModel):
    signup_id: str = Field(min_length=1, max_length=128)
    user_id: str | None = Field(default=None, max_length=128)
    display_name: str = Field(min_length=1, max_length=256)
    is_paid: bool = False


class EligibleGameCard(BaseModel):
    game_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=256)
    announcement_created_at: datetime
    price: int | float
    organizer_name: str = Field(max_length=256)
    unpaid_players: list[UnpaidPlayerItem] = Field(default_factory=list)

    @field_validator("price")
    @classmethod
    def _validate_price(cls, v: int | float) -> int | float:
        return _ensure_finite_number(v, "price")


class ReceiptEvaluationResponse(BaseModel):
    is_valid: bool
    summary_message: str  # "Чек принят" or "Чек отклонён"
    errors: list[ValidationIssue] = Field(default_factory=list)
    eligible_games: list[EligibleGameCard] = Field(default_factory=list)
    parsed: ParsedReceipt | None = None


class ReceiptUploadRequest(BaseModel):
    raw_text: str | None = None
    pdf_base64: str | None = None
    image_base64: str | None = None
    webapp_base_url: str = Field(default="", max_length=512)
    chat_id: int | str | None = None


class ReceiptUploadResponse(BaseModel):
    receipt_id: str
    tag: str
    button_text: str
    button_url: str | None = None
    evaluation: ReceiptEvaluationResponse
    parsed: ParsedReceipt | None = None


class DepositBalanceResponse(BaseModel):
    chat_id: int | str
    player_id: str = Field(min_length=1, max_length=128)
    balance: int | float

    @field_validator("balance")
    @classmethod
    def _validate_balance(cls, v: int | float) -> int | float:
        return _ensure_finite_number(v, "balance")


class ProcessReceiptDepositRequest(BaseModel):
    receipt_id: str = Field(min_length=1, max_length=256)
    chat_id: int | str
    player_id: str | None = Field(default=None, max_length=128)
    signup_id: str | None = Field(default=None, max_length=128)


class DepositTopupRequest(BaseModel):
    chat_id: int | str
    player_id: str = Field(min_length=1, max_length=128)
    amount: int | float
    receipt_id: str | None = Field(default=None, max_length=256)
    note: str | None = Field(default=None, max_length=500)

    @field_validator("amount")
    @classmethod
    def _validate_topup_amount(cls, v: int | float) -> int | float:
        return _ensure_finite_number(v, "amount", positive_only=True)


class DepositTopupResponse(BaseModel):
    ok: bool
    is_valid: bool
    message: str
    deposit_balance: float = 0.0
    charged_signups: list[dict[str, Any]] = Field(default_factory=list)

    @field_validator("deposit_balance")
    @classmethod
    def _validate_deposit_balance(cls, v: float) -> float:
        return float(_ensure_finite_number(v, "deposit_balance"))


class MarkPaidRequest(BaseModel):
    receipt_id: str = Field(min_length=1, max_length=256)
    game_id: str = Field(min_length=1, max_length=128)
    signup_id: str = Field(min_length=1, max_length=128)
    paid_amount: int | float | None = None

    @field_validator("paid_amount")
    @classmethod
    def _validate_paid_amount(cls, v: int | float | None) -> int | float | None:
        if v is None:
            return None
        return _ensure_finite_number(v, "paid_amount")


class MarkPaidResponse(BaseModel):
    ok: bool = True
    receipt_id: str
    receipt_number: str = ""
    game_id: str
    signup_id: str
    player_name: str = ""
    paid_amount: int | float = 0

    @field_validator("paid_amount")
    @classmethod
    def _validate_response_paid_amount(cls, v: int | float) -> int | float:
        return _ensure_finite_number(v, "paid_amount")