from __future__ import annotations

import logging
from typing import Any

from aiogram.types import Update
from fastapi import APIRouter, Header, HTTPException, Query, Request, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from backend.app.core.config import settings
from backend.app.core.security import verify_webhook_secret
from backend.app.core.time import utc_now
from backend.app.db.session import AsyncSessionLocal
from backend.app.domains.announcements.service import AnnouncementsService
from backend.app.domains.notifications.service import NotificationsService

logger = logging.getLogger(__name__)

router = APIRouter()


def _get_bot(request: Request) -> Any:
    bot = getattr(request.app.state, "bot", None)
    if bot is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Telegram bot is not initialized",
        )
    return bot


def _get_dispatcher(request: Request) -> Any:
    dp = getattr(request.app.state, "dp", None)
    if dp is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Dispatcher is not initialized",
        )
    return dp


def _normalize_batch_size(batch_size: int) -> int:
    return max(1, min(int(batch_size), 500))


@router.get("/health", tags=["system"])
async def healthcheck() -> dict[str, Any]:
    try:
        async with AsyncSessionLocal() as session:
            await session.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        logger.error("Healthcheck database probe failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database unavailable",
        ) from exc

    return {
        "status": "ok",
        "timezone": settings.timezone,
        "timestamp_utc": utc_now().isoformat(),
    }


@router.post("/notifications/flush", tags=["notifications"])
async def flush_notifications(
    request: Request,
    batch_size: int = Query(default=50, ge=1, le=500),
) -> dict[str, int]:
    bot = _get_bot(request)
    limit = _normalize_batch_size(batch_size)
    async with AsyncSessionLocal() as session:
        announcements = AnnouncementsService(session, bot=bot)
        await announcements.enqueue_due_payment_reminders()
        events_sent = await announcements.process_due_outbox_events(batch_size=limit)
        service = NotificationsService(session, bot=bot)
        sent = await service.dispatch_pending(bot, batch_size=limit)
    return {"sent": int(sent), "events_sent": int(events_sent)}


@router.post("/telegram/webhook", tags=["telegram"])
async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str | None = Header(default=None),
) -> dict[str, bool]:
    if not verify_webhook_secret(x_telegram_bot_api_secret_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Telegram webhook secret token",
        )

    bot = _get_bot(request)
    dp = _get_dispatcher(request)

    payload = await request.json()
    if not isinstance(payload, dict):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid Telegram update payload",
        )

    update = Update.model_validate(payload, context={"bot": bot})
    await dp.feed_update(bot, update)
    return {"ok": True}
