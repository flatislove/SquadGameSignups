from __future__ import annotations

from datetime import datetime
from enum import Enum

from pydantic import BaseModel, Field

DEFAULT_CURRENCY = "KZT"


class ValidationCode(str, Enum):
    MISSING_AMOUNT = "missing_amount"
    MISSING_RECEIPT_NUMBER = "missing_receipt_number"
    MISSING_PAID_AT = "missing_paid_at"
    MISSING_RECIPIENT = "missing_recipient"
    RECIPIENT_MISMATCH = "recipient_mismatch"
    PAID_BEFORE_ANNOUNCEMENT = "paid_before_announcement"
    DUPLICATE_RECEIPT_NUMBER = "duplicate_receipt_number"
    AMOUNT_MISMATCH = "amount_mismatch"
    GAME_PRICE_NOT_SET = "game_price_not_set"


class ValidationIssue(BaseModel):
    code: ValidationCode
    message: str


class ParsedReceipt(BaseModel):
    receipt_id: str
    amount: int | None = None
    currency: str = DEFAULT_CURRENCY
    recipient: str | None = None
    sender: str | None = None
    receipt_number: str | None = None
    paid_at: datetime | None = None
    raw_text: str


class UnpaidPlayerItem(BaseModel):
    signup_id: str
    user_id: str | None = None
    display_name: str
    is_paid: bool = False


class EligibleGameCard(BaseModel):
    game_id: str
    title: str
    announcement_created_at: datetime
    price: int
    organizer_name: str
    unpaid_players: list[UnpaidPlayerItem]


class ReceiptEvaluationResponse(BaseModel):
    receipt: ParsedReceipt
    is_valid: bool
    errors: list[ValidationIssue] = Field(default_factory=list)
    eligible_games: list[EligibleGameCard] = Field(default_factory=list)


class ReceiptUploadRequest(BaseModel):
    raw_text: str | None = None
    pdf_base64: str | None = None
    image_base64: str | None = None
    webapp_base_url: str = ""


class ReceiptUploadResponse(BaseModel):
    receipt_id: str
    tag: str
    button_text: str
    button_url: str | None = None
    evaluation: ReceiptEvaluationResponse


class MarkPaidRequest(BaseModel):
    receipt_id: str
    game_id: str
    signup_id: str


class MarkPaidResponse(BaseModel):
    ok: bool
    receipt_id: str
    receipt_number: str
    game_id: str
    signup_id: str
    player_name: str
    paid_amount: int