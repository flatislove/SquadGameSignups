from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.notifications.models import NotificationOutbox, OutboxStatus


class NotificationsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_idempotency_key(self, key: str) -> NotificationOutbox | None:
        stmt = select(NotificationOutbox).where(NotificationOutbox.idempotency_key == key)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def add_outbox_item(
        self,
        *,
        idempotency_key: str,
        user_id: int | None = None,
        tg_user_id: int,
        message_text: str,
    ) -> NotificationOutbox:
        existing = await self.get_by_idempotency_key(idempotency_key)
        if existing is not None:
            return existing

        item = NotificationOutbox(
            idempotency_key=idempotency_key,
            user_id=user_id,
            tg_user_id=tg_user_id,
            message_text=message_text,
            status=OutboxStatus.PENDING,
        )
        self.session.add(item)
        await self.session.flush()
        return item

    async def list_pending(self, limit: int = 50) -> list[NotificationOutbox]:
        stmt = (
            select(NotificationOutbox)
            .where(
                NotificationOutbox.status.in_([OutboxStatus.PENDING, OutboxStatus.FAILED]),
                NotificationOutbox.attempts < 5,
            )
            .order_by(NotificationOutbox.created_at.asc(), NotificationOutbox.id.asc())
            .limit(limit)
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())