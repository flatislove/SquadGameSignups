from __future__ import annotations

from datetime import timedelta
import logging
from uuid import UUID

from aiogram import Bot
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError, ConflictError
from backend.app.core.time import utc_now
from backend.app.domains.notifications.models import NotificationOutbox, OutboxStatus
from backend.app.domains.notifications.repository import NotificationsRepository

logger = logging.getLogger(__name__)


class NotificationsService:
    def __init__(self, session: AsyncSession, bot: Bot | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = NotificationsRepository(session)

    async def enqueue_chat_notification(
        self,
        *,
        chat_id: int,
        message_text: str,
        idempotency_prefix: str,
    ) -> NotificationOutbox:
        key = f"{idempotency_prefix}:chat:{chat_id}"
        try:
            async with self.session.begin_nested():
                return await self.repo.add_outbox_item(
                    idempotency_key=key,
                    user_id=None,
                    tg_user_id=chat_id,
                    message_text=message_text,
                    status=OutboxStatus.PENDING.value,
                )
        except IntegrityError as exc:
            logger.warning(
                "IntegrityError enqueueing chat notification for chat_id=%s key=%s",
                chat_id,
                key,
                exc_info=True,
            )
            raise ConflictError("Notification with this idempotency key already exists") from exc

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

        try:
            async with self.session.begin_nested():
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
        except IntegrityError as exc:
            logger.warning(
                "IntegrityError enqueueing user notifications prefix=%s",
                idempotency_prefix,
                exc_info=True,
            )
            raise ConflictError("Duplicate notification idempotency key in batch") from exc

        return created

    async def dispatch_pending(self, bot: Bot | None = None, batch_size: int = 50) -> int:
        active_bot = bot if bot is not None else self.bot
        if active_bot is None:
            raise AppError(
                "BOT_UNAVAILABLE",
                "Telegram bot instance is not configured",
                status_code=503,
            )

        safe_batch_size = max(1, min(int(batch_size), 500))
        pending_items = await self.repo.list_pending(limit=safe_batch_size)
        sent_count = 0

        for item in pending_items:
            attempts = int(item.attempts or 0) + 1
            item.attempts = attempts
            try:
                await active_bot.send_message(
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
                logger.warning(
                    "Failed to dispatch outbox item id=%s tg_user_id=%s attempt=%s",
                    getattr(item, "id", None),
                    item.tg_user_id,
                    attempts,
                    exc_info=True,
                )
                item.status = OutboxStatus.FAILED.value
                item.last_error = str(exc)[:500]
                if hasattr(item, "next_retry_at"):
                    item.next_retry_at = utc_now() + timedelta(seconds=min(300, 30 * attempts))
            await self.session.flush()

        await self.session.commit()
        return sent_count
