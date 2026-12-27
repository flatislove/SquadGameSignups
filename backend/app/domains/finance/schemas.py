from __future__ import annotations

from datetime import datetime
from decimal import Decimal
import math
from typing import Any, Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.domains.finance.models import ReceiptStatus

_ALLOWED_RECEIPT_STATUSES = frozenset(item.value for item in ReceiptStatus)
CheckDepositStatus = Literal["approved", "pending", "rejected"]


def _clean_finite_amount(value: Any, *, non_negative: bool = False) -> Any:
    if value is None or isinstance(value, bool):
        return None
    try:
        if isinstance(value, Decimal):
            if not value.is_finite():
                raise ValueError("amount must be a finite number")
            cleaned_dec = value.quantize(Decimal("0.01"))
            if non_negative and cleaned_dec < Decimal("0.00"):
                raise ValueError("amount must be non-negative")
            return float(cleaned_dec)
        parsed = float(value)
    except (TypeError, ValueError):
        return value
    if not math.isfinite(parsed):
        raise ValueError("amount must be a finite number")
    rounded = round(parsed, 2)
    if non_negative and rounded < 0.0:
        raise ValueError("amount must be non-negative")
    return rounded


class PaymentReceiptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: uuid.UUID
    community_id: uuid.UUID | None = None
    game_id: uuid.UUID | None = None
    user_id: uuid.UUID
    receipt_number: str | None = Field(default=None, max_length=64)
    file_name: str = Field(..., min_length=1, max_length=255)
    content_type: str = Field(..., min_length=1, max_length=128)
    file_size_bytes: int = Field(..., ge=0)
    file_sha256: str = Field(..., min_length=1, max_length=128)
    expected_recipient: str | None = Field(default=None, max_length=255)
    detected_recipient: str | None = Field(default=None, max_length=255)
    amount: float | None = Field(default=None, ge=0.0)
    status: ReceiptStatus
    rejection_reason: str | None = Field(default=None, max_length=512)
    receipt_local_time: datetime | None = None
    created_at: datetime

    @field_validator("content_type", mode="before")
    @classmethod
    def _normalize_content_type(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().lower().split(";", 1)[0].strip()
        return value

    @field_validator("file_sha256", mode="before")
    @classmethod
    def _normalize_sha256(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("amount", mode="before")
    @classmethod
    def _normalize_amount(cls, value: Any) -> Any:
        return _clean_finite_amount(value, non_negative=True)

    @field_validator("status", mode="before")
    @classmethod
    def _normalize_status(cls, value: Any) -> Any:
        if isinstance(value, ReceiptStatus):
            return value
        if isinstance(value, str):
            cleaned = value.strip().lower()
            if cleaned in _ALLOWED_RECEIPT_STATUSES:
                return ReceiptStatus(cleaned)
        return value

    @field_validator(
        "receipt_number",
        "file_name",
        "expected_recipient",
        "detected_recipient",
        "rejection_reason",
        mode="before",
    )
    @classmethod
    def _clean_optional_text(cls, value: Any, info: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = " ".join(value.strip().split())
            if getattr(info, "field_name", "") == "file_name":
                return cleaned or "receipt"
            return cleaned or None
        return value


class CheckDepositResultResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="allow")

    success: bool
    payment_status: CheckDepositStatus
    duplicate: bool = False
    extracted_amount: float | None = Field(default=None, ge=0.0)
    expected_amount: float | None = Field(default=None, ge=0.0)
    receipt_id: uuid.UUID | None = None
    receipt_number: str | None = None
    raw_text: str | None = None
    ocr_warning: str | None = None
    warning: str | None = None
    new_balance: float | None = Field(default=None, ge=0.0)
    transaction: dict[str, Any] | None = None
    existing_transaction: dict[str, Any] | None = None
    reason: str | None = None
    message: str | None = None

    @field_validator("extracted_amount", "expected_amount", "new_balance", mode="before")
    @classmethod
    def _normalize_numeric_fields(cls, value: Any) -> Any:
        return _clean_finite_amount(value, non_negative=True)

    @field_validator("receipt_id", mode="before")
    @classmethod
    def _normalize_receipt_id(cls, value: Any) -> Any:
        if value is None or value == "":
            return None
        return value

    @field_validator("receipt_number", mode="before")
    @classmethod
    def _normalize_receipt_number(cls, value: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("payment_status", mode="before")
    @classmethod
    def _normalize_payment_status(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().lower()
        return value
