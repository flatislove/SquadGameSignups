from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.finance.models import PaymentReceipt, ReceiptStatus


class FinanceRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, receipt_id: int) -> PaymentReceipt | None:
        stmt = select(PaymentReceipt).where(PaymentReceipt.id == receipt_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_game_and_sha256(
        self,
        game_id: uuid.UUID,
        file_sha256: str,
    ) -> PaymentReceipt | None:
        stmt = select(PaymentReceipt).where(
            PaymentReceipt.game_id == game_id,
            PaymentReceipt.file_sha256 == file_sha256,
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
        user_id: int,
        file_name: str,
        content_type: str,
        file_size_bytes: int,
        file_sha256: str,
        expected_recipient: str | None,
        detected_recipient: str | None,
        amount: float | None,
        extracted_text: str | None,
        status: ReceiptStatus,
        rejection_reason: str | None,
        receipt_local_time,
    ) -> PaymentReceipt:
        receipt = PaymentReceipt(
            game_id=game_id,
            user_id=user_id,
            file_name=file_name,
            content_type=content_type,
            file_size_bytes=file_size_bytes,
            file_sha256=file_sha256,
            expected_recipient=expected_recipient,
            detected_recipient=detected_recipient,
            amount=amount,
            extracted_text=extracted_text,
            status=status,
            rejection_reason=rejection_reason,
            receipt_local_time=receipt_local_time,
        )
        self.session.add(receipt)
        await self.session.flush()
        return receipt