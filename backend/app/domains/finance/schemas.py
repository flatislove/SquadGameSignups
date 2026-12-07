from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from backend.app.domains.finance.models import ReceiptStatus


class PaymentReceiptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    game_id: uuid.UUID
    user_id: uuid.UUID
    file_name: str
    content_type: str
    file_size_bytes: int
    file_sha256: str
    expected_recipient: str | None = None
    detected_recipient: str | None = None
    amount: float | None = None
    status: ReceiptStatus
    rejection_reason: str | None = None
    receipt_local_time: datetime | None = None
    created_at: datetime