from __future__ import annotations

import logging
import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.finance.models import PaymentReceipt, ReceiptStatus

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
