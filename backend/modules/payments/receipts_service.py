from __future__ import annotations

from datetime import datetime
from typing import Any

from backend.core.auth import CurrentUser
from backend.core.errors import ConflictError, ForbiddenError
from backend.core.permissions import resolve_access_context
from backend.modules.payments.receipts_repo import ReceiptsRepo
from backend.modules.payments.schemas import DepositTxnCreateSchema
from backend.modules.payments.service import PaymentsService


class ReceiptsService:
    def __init__(
        self,
        repo: ReceiptsRepo | None = None,
        payments_service: PaymentsService | None = None,
    ) -> None:
        self.repo = repo or ReceiptsRepo()
        self.payments_service = payments_service or PaymentsService()

    async def verify_and_credit(
        self,
        chat_id: int,
        receipt_number: str,
        amount: float,
        user: CurrentUser,
        player_id: str | None = None,
        game_id: str | None = None,
        recipient: str = "",
        paid_at: datetime | None = None,
        status: str = "accepted",
        raw_text: str = "",
        credit_deposit: bool = True,
    ) -> dict[str, Any]:
        ctx = await resolve_access_context(user, chat_id)
        if not ctx.is_admin and not ctx.is_stats:
            raise ForbiddenError("Недостаточно прав для проверки чеков")

        clean_num = receipt_number.strip()
        existing = await self.repo.get_by_number(chat_id=chat_id, receipt_number=clean_num)
        if existing:
            raise ConflictError("Чек с таким номером уже зарегистрирован в группе")

        receipt = await self.repo.create(
            {
                "chat_id": chat_id,
                "player_id": player_id,
                "game_id": game_id,
                "receipt_number": clean_num,
                "recipient": recipient.strip(),
                "amount": round(float(amount), 2),
                "paid_at": paid_at.isoformat() if paid_at else None,
                "status": status,
                "raw_text": raw_text,
            }
        )

        transaction: dict[str, Any] | None = None
        if credit_deposit and status == "accepted" and player_id and float(amount) > 0:
            transaction = await self.payments_service.create_transaction(
                DepositTxnCreateSchema(
                    chat_id=chat_id,
                    player_id=player_id,
                    amount=float(amount),
                    txn_type="deposit",
                    game_id=game_id,
                    receipt_verification_id=str(receipt.get("id") or ""),
                    notes=f"Чек #{clean_num}",
                ),
                user=user,
            )

        return {"receipt": receipt, "transaction": transaction}

    async def list_receipts(self, chat_id: int, player_id: str | None = None) -> list[dict[str, Any]]:
        return await self.repo.list_by_chat(chat_id=chat_id, player_id=player_id)