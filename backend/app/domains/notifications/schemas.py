from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from backend.app.domains.notifications.models import OutboxStatus


class NotificationOutboxResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    idempotency_key: str
    user_id: uuid.UUID | None = None
    tg_user_id: int
    status: OutboxStatus
    attempts: int
    last_error: str | None = None
    sent_at: datetime | None = None
    created_at: datetime