from __future__ import annotations

import logging
import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.finance.models import (
    DepositTransactions,
    PaymentReceipt,
    PlayerGroupDeposits,
    ReceiptStatus,
)

logger = logging.getLogger(__name__)


def _normalize_status_value(status: str | ReceiptStatus) -> str:
    if isinstance(status, ReceiptStatus):
        return status.value
    cleaned = str(status).strip().lower()
    return cleaned or ReceiptStatus.PENDING.value


class FinanceRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, receipt_id: uuid.UUID) -> PaymentReceipt | None:
        stmt = select(PaymentReceipt).where(PaymentReceipt.id == receipt_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_game_and_sha256(
        self,
        game_id: uuid.UUID,
        file_sha256: str,
    ) -> PaymentReceipt | None:
        clean_hash = (file_sha256 or "").strip().lower()
        if not clean_hash:
            return None
        stmt = select(PaymentReceipt).where(
            PaymentReceipt.game_id == game_id,
            PaymentReceipt.file_sha256 == clean_hash,
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_game(self, game_id: uuid.UUID) -> list[PaymentReceipt]:
        stmt = (
            select(PaymentReceipt)
            .where(PaymentReceipt.game_id == game_id)
            .order_by(PaymentReceipt.created_at.desc(), PaymentReceipt.id.desc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create_receipt(
        self,
        *,
        game_id: uuid.UUID,
        user_id: uuid.UUID,
        file_name: str,
        content_type: str,
        file_size_bytes: int,
        file_sha256: str,
        expected_recipient: str | None,
        detected_recipient: str | None,
        amount: float | None,
        extracted_text: str | None,
        status: ReceiptStatus | str,
        rejection_reason: str | None,
        receipt_local_time,
    ) -> PaymentReceipt:
        clean_hash = file_sha256.strip().lower()
        existing = await self.get_by_game_and_sha256(game_id, clean_hash)
        if existing is not None:
            return existing

        receipt = PaymentReceipt(
            game_id=game_id,
            user_id=user_id,
            file_name=file_name,
            content_type=content_type,
            file_size_bytes=int(file_size_bytes),
            file_sha256=clean_hash,
            expected_recipient=expected_recipient,
            detected_recipient=detected_recipient,
            amount=amount,
            extracted_text=extracted_text,
            status=_normalize_status_value(status),
            rejection_reason=rejection_reason,
            receipt_local_time=receipt_local_time,
        )
        try:
            async with self.session.begin_nested():
                self.session.add(receipt)
                await self.session.flush()
            return receipt
        except IntegrityError:
            logger.debug(
                "Duplicate receipt sha256=%s for game_id=%s hit unique constraint; reloading",
                clean_hash,
                game_id,
            )
            existing_after_race = await self.get_by_game_and_sha256(game_id, clean_hash)
            if existing_after_race is not None:
                return existing_after_race
            raise

    async def get_player_group_deposits(
        self,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
    ) -> float:
        """Get current player group deposit balance."""
        stmt = select(PlayerGroupDeposits.balance).where(
            PlayerGroupDeposits.community_id == community_id,
            PlayerGroupDeposits.player_id == player_id,
        )
        result = await self.session.execute(stmt)
        balance = result.scalar_one_or_none()
        return float(balance) if balance is not None else 0.0

    async def list_player_deposit_transactions(
        self,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
    ) -> list[dict]:
        """List deposit transactions for a player in a community."""
        stmt = (
            select(DepositTransactions)
            .where(
                DepositTransactions.community_id == community_id,
                DepositTransactions.player_id == player_id,
            )
            .order_by(DepositTransactions.created_at.desc(), DepositTransactions.id.desc())
        )
        result = await self.session.execute(stmt)
        rows = result.scalars().all()
        return [
            {
                "id": str(row.id),
                "txn_type": row.txn_type,
                "amount": float(row.amount),
                "game_id": str(row.game_id) if row.game_id else None,
                "game_signup_id": str(row.game_signup_id) if row.game_signup_id else None,
                "receipt_number": row.receipt_number,
                "paid_at": row.paid_at.isoformat() if row.paid_at else None,
                "notes": row.notes,
                "created_at": row.created_at.isoformat() if row.created_at else None,
            }
            for row in rows
        ]

    async def create_deposit_transaction(
        self,
        *,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        amount: float,
        txn_type: str,
        game_id: uuid.UUID | None = None,
        game_signup_id: uuid.UUID | None = None,
        receipt_number: str | None = None,
    ) -> dict:
        """Create a new deposit transaction record."""
        txn = DepositTransactions(
            community_id=community_id,
            player_id=player_id,
            amount=amount,
            txn_type=txn_type,
            game_id=game_id,
            game_signup_id=game_signup_id,
            receipt_number=receipt_number,
        )
        self.session.add(txn)
        await self.session.flush()
        return {
            "id": str(txn.id),
            "txn_type": txn.txn_type,
            "amount": float(txn.amount),
            "game_id": str(txn.game_id) if txn.game_id else None,
            "game_signup_id": str(txn.game_signup_id) if txn.game_signup_id else None,
            "receipt_number": txn.receipt_number,
            "paid_at": txn.paid_at.isoformat() if txn.paid_at else None,
            "notes": txn.notes,
            "created_at": txn.created_at.isoformat() if txn.created_at else None,
        }
