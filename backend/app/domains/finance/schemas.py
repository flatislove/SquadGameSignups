from __future__ import annotations

from datetime import datetime
import math
from typing import Any
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.domains.finance.models import ReceiptStatus

_ALLOWED_RECEIPT_STATUSES = frozenset(item.value for item in ReceiptStatus)


class PaymentReceiptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: uuid.UUID
    game_id: uuid.UUID
    user_id: uuid.UUID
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
        if value is None or isinstance(value, bool):
            return None
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            return value
        if not math.isfinite(parsed):
            raise ValueError("amount must be a finite number")
        return round(parsed, 2)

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
