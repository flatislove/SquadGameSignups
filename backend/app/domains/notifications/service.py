from __future__ import annotations

from aiogram import Bot
from sqlalchemy.ext.asyncio import AsyncSession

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
    ) -> list[NotificationOutbox]:
        unique_ids = list(dict.fromkeys(uid for uid in tg_user_ids if uid))
        created: list[NotificationOutbox] = []

        for tg_uid in unique_ids:
            key = f"{idempotency_prefix}:tg:{tg_uid}"
            item = await self.repo.add_outbox_item(
                idempotency_key=key,
                user_id=None,
                tg_user_id=tg_uid,
                message_text=message_text,
                status=OutboxStatus.PENDING.value,
            )
            created.append(item)

        return created

    async def dispatch_pending(self, bot: Bot, batch_size: int = 50) -> int:
        pending_items = await self.repo.list_pending(limit=batch_size)
        sent_count = 0

        for item in pending_items:
            item.attempts += 1
            try:
                await bot.send_message(
                    chat_id=item.tg_user_id,
                    text=item.message_text,
                    parse_mode="HTML",
                )
                item.status = OutboxStatus.SENT.value
                item.sent_at = utc_now()
                item.last_error = None
                sent_count += 1
            except Exception as exc:
                item.status = OutboxStatus.FAILED.value
                item.last_error = str(exc)[:500]
            await self.session.flush()

        await self.session.commit()
        return sent_count