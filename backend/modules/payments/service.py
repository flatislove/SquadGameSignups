from __future__ import annotations

from typing import Any

from backend.core.auth import CurrentUser
from backend.core.errors import ForbiddenError
from backend.core.permissions import resolve_access_context
from backend.modules.payments.repo import PaymentsRepo
from backend.modules.payments.schemas import DepositTxnCreateSchema


class PaymentsService:
    def __init__(self, repo: PaymentsRepo | None = None) -> None:
        self.repo = repo or PaymentsRepo()

    async def get_balance(self, chat_id: int, player_id: str) -> float:
        row = await self.repo.get_deposit(chat_id=chat_id, player_id=player_id)
        return float(row.get("balance") or 0.0) if row else 0.0

    async def create_transaction(self, data: DepositTxnCreateSchema, user: CurrentUser) -> dict[str, Any]:
        ctx = await resolve_access_context(user, data.chat_id)
        if not ctx.is_admin:
            raise ForbiddenError("Недостаточно прав для проведения операций по балансу")

        current_balance = await self.get_balance(data.chat_id, data.player_id)
        delta = float(data.amount) if data.txn_type in ("deposit", "refund", "adjustment") else -abs(float(data.amount))
        next_balance = round(current_balance + delta, 2)

        await self.repo.upsert_deposit(data.chat_id, data.player_id, next_balance)
        return await self.repo.create_transaction(
            {
                "chat_id": data.chat_id,
                "player_id": data.player_id,
                "amount": delta,
                "balance_after": next_balance,
                "txn_type": data.txn_type,
                "game_id": data.game_id,
                "signup_id": data.signup_id,
                "receipt_verification_id": data.receipt_verification_id,
                "notes": data.notes.strip(),
            }
        )

    async def list_transactions(self, chat_id: int, player_id: str | None = None) -> list[dict[str, Any]]:
        return await self.repo.list_transactions(chat_id=chat_id, player_id=player_id)