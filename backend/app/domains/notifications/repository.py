from __future__ import annotations

import logging
import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.notifications.models import NotificationOutbox, OutboxStatus

logger = logging.getLogger(__name__)

_MAX_DISPATCH_ATTEMPTS = 5


def _status_value(value: str | OutboxStatus | None, default: OutboxStatus) -> str:
    if value is None:
        return default.value
    if isinstance(value, OutboxStatus):
        return value.value
    cleaned = str(value).strip().lower()
    return cleaned or default.value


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
        user_id: uuid.UUID | None = None,
        tg_user_id: int,
        message_text: str,
        status: str | OutboxStatus | None = None,
    ) -> NotificationOutbox:
        clean_key = idempotency_key.strip()
        if not clean_key:
            raise ValueError("idempotency_key must not be empty")

        existing = await self.get_by_idempotency_key(clean_key)
        if existing is not None:
            return existing

        item = NotificationOutbox(
            idempotency_key=clean_key,
            user_id=user_id,
            tg_user_id=int(tg_user_id),
            message_text=message_text,
            status=_status_value(status, OutboxStatus.PENDING),
        )
        try:
            async with self.session.begin_nested():
                self.session.add(item)
                await self.session.flush()
            return item
        except IntegrityError:
            logger.debug(
                "Duplicate idempotency_key=%s hit unique constraint; reloading existing record",
                clean_key,
            )
            existing_after_race = await self.get_by_idempotency_key(clean_key)
            if existing_after_race is not None:
                return existing_after_race
            raise

    async def list_pending(self, limit: int = 50) -> list[NotificationOutbox]:
        safe_limit = max(1, min(int(limit), 500))
        stmt = (
            select(NotificationOutbox)
            .where(
                NotificationOutbox.status.in_(
                    [OutboxStatus.PENDING.value, OutboxStatus.FAILED.value]
                ),
                NotificationOutbox.attempts < _MAX_DISPATCH_ATTEMPTS,
            )
            .order_by(NotificationOutbox.created_at.asc(), NotificationOutbox.id.asc())
            .limit(safe_limit)
            .with_for_update(skip_locked=True)
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())
