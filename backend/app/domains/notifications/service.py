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

    async def enqueue_users_notification(
        self,
        *,
        user_ids: list[int],
        message_text: str,
        idempotency_prefix: str,
    ) -> list[NotificationOutbox]:
        unique_ids = list(dict.fromkeys(user_ids))
        users_map = await self.repo.get_users_map(unique_ids)
        created: list[NotificationOutbox] = []

        for uid in unique_ids:
            user = users_map.get(uid)
            if user is None or not user.is_active:
                continue
            key = f"{idempotency_prefix}:u:{uid}"
            item = await self.repo.add_outbox_item(
                idempotency_key=key,
                user_id=user.id,
                tg_user_id=user.tg_user_id,
                message_text=message_text,
            )
            created.append(item)

        return created

    async def dispatch_pending(self, bot: Bot, batch_size: int = 50) -> int:
        pending_items = await self.repo.list_pending(limit=batch_size)
        sent_count = 0

        for item in pending_items:
            item.attempts += 1
            try:
                await bot.send_message(chat_id=item.tg_user_id, text=item.message_text)
                item.status = OutboxStatus.SENT
                item.sent_at = utc_now()
                item.last_error = None
                sent_count += 1
            except Exception as exc:
                item.status = OutboxStatus.FAILED
                item.last_error = str(exc)[:500]

        await self.session.commit()
        return sent_count