from __future__ import annotations

from datetime import timedelta
from uuid import UUID

from aiogram import Bot
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError
from backend.app.core.time import utc_now
from backend.app.domains.notifications.models import NotificationOutbox, OutboxStatus
from backend.app.domains.notifications.repository import NotificationsRepository


class NotificationsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = NotificationsRepository(session)

    async def enqueue_chat_notification(
        self,
        *,
        chat_id: int,
        message_text: str,
        idempotency_prefix: str,
    ) -> NotificationOutbox:
        key = f"{idempotency_prefix}:chat:{chat_id}"
        return await self.repo.add_outbox_item(
            idempotency_key=key,
            user_id=None,
            tg_user_id=chat_id,
            message_text=message_text,
            status=OutboxStatus.PENDING.value,
        )

    async def enqueue_users_notification(
        self,
        *,
        tg_user_ids: list[int],
        message_text: str,
        idempotency_prefix: str,
        user_ids_by_tg_id: dict[int, UUID] | None = None,
    ) -> list[NotificationOutbox]:
        unique_ids = list(dict.fromkeys(uid for uid in tg_user_ids if uid))
        created: list[NotificationOutbox] = []
        id_map = user_ids_by_tg_id or {}

        for tg_uid in unique_ids:
            key = f"{idempotency_prefix}:tg:{tg_uid}"
            item = await self.repo.add_outbox_item(
                idempotency_key=key,
                user_id=id_map.get(tg_uid),
                tg_user_id=tg_uid,
                message_text=message_text,
                status=OutboxStatus.PENDING.value,
            )
            created.append(item)

        return created

    async def dispatch_pending(self, bot: Bot | None, batch_size: int = 50) -> int:
        if bot is None:
            raise AppError("BOT_UNAVAILABLE", "Telegram bot instance is not configured")

        pending_items = await self.repo.list_pending(limit=batch_size)
        sent_count = 0

        for item in pending_items:
            attempts = int(item.attempts or 0) + 1
            item.attempts = attempts
            try:
                await bot.send_message(
                    chat_id=item.tg_user_id,
                    text=item.message_text,
                    parse_mode="HTML",
                )
                item.status = OutboxStatus.SENT.value
                item.sent_at = utc_now()
                item.last_error = None
                if hasattr(item, "next_retry_at"):
                    item.next_retry_at = None
                sent_count += 1
            except Exception as exc:
                item.status = OutboxStatus.FAILED.value
                item.last_error = str(exc)[:500]
                if hasattr(item, "next_retry_at"):
                    item.next_retry_at = utc_now() + timedelta(seconds=min(300, 30 * attempts))
            await self.session.flush()

        await self.session.commit()
        return sent_count
