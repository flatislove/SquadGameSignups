from __future__ import annotations

from typing import Literal
from pydantic import BaseModel


class DepositTxnCreateSchema(BaseModel):
    chat_id: int
    player_id: str
    amount: float
    txn_type: Literal["deposit", "game_charge", "refund", "adjustment"] = "deposit"
    game_id: str | None = None
    signup_id: str | None = None
    receipt_verification_id: str | None = None
    notes: str = ""