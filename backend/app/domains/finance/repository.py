from __future__ import annotations

from datetime import datetime, timezone
import logging
from typing import Any
import uuid

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.finance.models import (
    DepositTransactions,
    DepositTxnType,
    PaymentReceipt,
    PlayerGroupDeposits,
    ReceiptStatus,
)

logger = logging.getLogger(__name__)

_VALID_TXN_TYPES = {item.value for item in DepositTxnType}
_VALID_RECEIPT_STATUSES = {item.value for item in ReceiptStatus}


def _normalize_status_value(status: str | ReceiptStatus | None) -> str:
    if isinstance(status, ReceiptStatus):
        return status.value
    cleaned = str(status or "").strip().lower()
    if cleaned in _VALID_RECEIPT_STATUSES:
        return cleaned
    return ReceiptStatus.PENDING.value


def _normalize_txn_type_value(txn_type: str | DepositTxnType) -> str:
    if isinstance(txn_type, DepositTxnType):
        return txn_type.value
    cleaned = str(txn_type).strip().lower()
    if cleaned in _VALID_TXN_TYPES:
        return cleaned
    return DepositTxnType.DEPOSIT.value


def _serialize_transaction(row: DepositTransactions) -> dict[str, Any]:
    txn_val = (
        row.txn_type.value
        if isinstance(row.txn_type, DepositTxnType)
        else str(row.txn_type)
    )
    raw_status = getattr(row, "status", None)
    status_val = (
        raw_status.value
        if isinstance(raw_status, ReceiptStatus)
        else (str(raw_status).strip().lower() if raw_status else None)
    )
    raw_receipt_id = getattr(row, "receipt_id", None)

    return {
        "id": str(row.id),
        "community_id": str(row.community_id) if row.community_id else None,
        "player_id": str(row.player_id) if row.player_id else None,
        "txn_type": txn_val,
        "status": status_val,
        "receipt_id": str(raw_receipt_id) if raw_receipt_id else None,
        "amount": float(row.amount),
        "game_id": str(row.game_id) if row.game_id else None,
        "game_signup_id": str(row.game_signup_id) if row.game_signup_id else None,
        "receipt_number": row.receipt_number,
        "paid_at": row.paid_at.isoformat() if row.paid_at else None,
        "notes": row.notes or "",
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


class FinanceRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, receipt_id: uuid.UUID) -> PaymentReceipt | None:
        stmt = select(PaymentReceipt).where(PaymentReceipt.id == receipt_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_game_and_sha256(
        self,
        game_id: uuid.UUID | None,
        file_sha256: str,
        *,
        community_id: uuid.UUID | None = None,
    ) -> PaymentReceipt | None:
        clean_hash = (file_sha256 or "").strip().lower()
        if not clean_hash:
            return None
        conditions = [PaymentReceipt.file_sha256 == clean_hash]
        if game_id is not None:
            conditions.append(PaymentReceipt.game_id == game_id)
        elif community_id is not None and hasattr(PaymentReceipt, "community_id"):
            conditions.append(PaymentReceipt.community_id == community_id)
        stmt = (
            select(PaymentReceipt)
            .where(*conditions)
            .order_by(PaymentReceipt.created_at.desc(), PaymentReceipt.id.desc())
            .limit(1)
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
        game_id: uuid.UUID | None,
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
        receipt_local_time: datetime | None,
        community_id: uuid.UUID | None = None,
        receipt_number: str | None = None,
    ) -> PaymentReceipt:
        clean_hash = file_sha256.strip().lower()
        existing = await self.get_by_game_and_sha256(
            game_id,
            clean_hash,
            community_id=community_id,
        )
        if existing is not None:
            return existing

        kwargs: dict[str, Any] = {
            "game_id": game_id,
            "user_id": user_id,
            "file_name": file_name,
            "content_type": content_type,
            "file_size_bytes": int(file_size_bytes),
            "file_sha256": clean_hash,
            "expected_recipient": expected_recipient,
            "detected_recipient": detected_recipient,
            "amount": amount,
            "extracted_text": extracted_text,
            "status": _normalize_status_value(status),
            "rejection_reason": rejection_reason,
            "receipt_local_time": receipt_local_time,
        }
        if community_id is not None and hasattr(PaymentReceipt, "community_id"):
            kwargs["community_id"] = community_id
        clean_receipt_number = (receipt_number or "").strip() or None
        if clean_receipt_number is not None and hasattr(PaymentReceipt, "receipt_number"):
            kwargs["receipt_number"] = clean_receipt_number

        receipt = PaymentReceipt(**kwargs)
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
            existing_after_race = await self.get_by_game_and_sha256(
                game_id,
                clean_hash,
                community_id=community_id,
            )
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

    async def set_player_group_deposit(
        self,
        *,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        balance: float,
    ) -> float:
        """Create or update player group deposit balance atomically."""
        rounded_balance = round(float(balance), 2)
        now_utc = datetime.now(timezone.utc)

        values: dict[str, Any] = {
            "community_id": community_id,
            "player_id": player_id,
            "balance": rounded_balance,
        }
        update_set: dict[str, Any] = {"balance": rounded_balance}
        if hasattr(PlayerGroupDeposits, "updated_at"):
            values["updated_at"] = now_utc
            update_set["updated_at"] = now_utc

        stmt = (
            pg_insert(PlayerGroupDeposits)
            .values(**values)
            .on_conflict_do_update(
                constraint="uq_player_group_deposits_community_player",
                set_=update_set,
            )
            .returning(PlayerGroupDeposits.balance)
        )
        async with self.session.begin_nested():
            result = await self.session.execute(stmt)
            saved_balance = result.scalar_one()
        return float(saved_balance)

    async def get_transaction_by_receipt_number(
        self,
        community_id: uuid.UUID | None,
        receipt_number: str,
    ) -> dict[str, Any] | None:
        clean_number = (receipt_number or "").strip()
        if not clean_number:
            return None
        conditions = [DepositTransactions.receipt_number == clean_number]
        if community_id is not None:
            conditions.append(DepositTransactions.community_id == community_id)
        stmt = (
            select(DepositTransactions)
            .where(*conditions)
            .order_by(DepositTransactions.created_at.desc(), DepositTransactions.id.desc())
            .limit(1)
        )
        result = await self.session.execute(stmt)
        row = result.scalar_one_or_none()
        return _serialize_transaction(row) if row is not None else None

    async def list_player_deposit_transactions(
        self,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
    ) -> list[dict[str, Any]]:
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
        return [_serialize_transaction(row) for row in rows]

    async def create_deposit_transaction(
        self,
        *,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        amount: float,
        txn_type: str | DepositTxnType,
        status: str | ReceiptStatus | None = None,
        receipt_id: uuid.UUID | None = None,
        game_id: uuid.UUID | None = None,
        game_signup_id: uuid.UUID | None = None,
        receipt_number: str | None = None,
        paid_at: datetime | None = None,
        notes: str | None = "",
    ) -> dict[str, Any]:
        """Create a new deposit transaction record."""
        clean_receipt_number = (receipt_number or "").strip() or None
        clean_notes = (notes or "").strip()
        kwargs: dict[str, Any] = {
            "community_id": community_id,
            "player_id": player_id,
            "amount": round(float(amount), 2),
            "txn_type": _normalize_txn_type_value(txn_type),
            "game_id": game_id,
            "game_signup_id": game_signup_id,
            "receipt_number": clean_receipt_number,
            "paid_at": paid_at,
            "notes": clean_notes,
        }
        if status is not None and hasattr(DepositTransactions, "status"):
            kwargs["status"] = _normalize_status_value(status)
        if receipt_id is not None and hasattr(DepositTransactions, "receipt_id"):
            kwargs["receipt_id"] = receipt_id

        txn = DepositTransactions(**kwargs)
        async with self.session.begin_nested():
            self.session.add(txn)
            await self.session.flush()
        return _serialize_transaction(txn)
