from __future__ import annotations

from datetime import datetime
from typing import Any
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.domains.notifications.models import OutboxStatus

_ALLOWED_OUTBOX_STATUSES = frozenset(item.value for item in OutboxStatus)


class NotificationOutboxResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: uuid.UUID
    idempotency_key: str
    user_id: uuid.UUID | None = None
    tg_user_id: int
    status: OutboxStatus
    attempts: int = Field(default=0, ge=0)
    last_error: str | None = None
    sent_at: datetime | None = None
    created_at: datetime

    @field_validator("status", mode="before")
    @classmethod
    def _normalize_status(cls, value: Any) -> Any:
        if isinstance(value, OutboxStatus):
            return value
        if isinstance(value, str):
            cleaned = value.strip().lower()
            if cleaned in _ALLOWED_OUTBOX_STATUSES:
                return OutboxStatus(cleaned)
        return value

    @field_validator("last_error", mode="before")
    @classmethod
    def _clean_last_error(cls, value: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned[:500] if cleaned else None
        return value
