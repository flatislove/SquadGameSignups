from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field

DEFAULT_CURRENCY = "KZT"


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
    receipt_id: str
    amount: int | float | None = None
    currency: str = DEFAULT_CURRENCY
    recipient: str | None = None
    sender: str | None = None
    receipt_number: str | None = None
    paid_at: datetime | None = None
    raw_text: str = ""


class UnpaidPlayerItem(BaseModel):
    signup_id: str
    user_id: str | None = None
    display_name: str
    is_paid: bool = False


class EligibleGameCard(BaseModel):
    game_id: str
    title: str
    announcement_created_at: datetime
    price: int | float
    organizer_name: str
    unpaid_players: list[UnpaidPlayerItem]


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
    webapp_base_url: str = ""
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
    player_id: str
    balance: int | float


class ProcessReceiptDepositRequest(BaseModel):
    receipt_id: str
    chat_id: int | str
    player_id: str | None = None
    signup_id: str | None = None


class DepositTopupRequest(BaseModel):
    chat_id: int | str
    player_id: str
    amount: int | float
    receipt_id: str | None = None
    note: str | None = None


class DepositTopupResponse(BaseModel):
    ok: bool
    is_valid: bool
    message: str
    deposit_balance: float = 0.0
    charged_signups: list[dict[str, Any]] = Field(default_factory=list)


class MarkPaidRequest(BaseModel):
    receipt_id: str
    game_id: str
    signup_id: str
    paid_amount: int | float | None = None


class MarkPaidResponse(BaseModel):
    ok: bool = True
    receipt_id: str
    receipt_number: str = ""
    game_id: str
    signup_id: str
    player_name: str = ""
    paid_amount: int | float = 0