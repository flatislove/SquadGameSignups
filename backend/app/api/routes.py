from __future__ import annotations

from aiogram.types import Update
from fastapi import APIRouter, Header, HTTPException, Request, status
from sqlalchemy import text

from backend.app.core.config import settings
from backend.app.core.security import verify_webhook_secret
from backend.app.core.time import utc_now
from backend.app.db.session import AsyncSessionLocal
from backend.app.domains.notifications.service import NotificationsService

router = APIRouter()


@router.get("/health", tags=["system"])
async def healthcheck() -> dict:
    async with AsyncSessionLocal() as session:
        await session.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "timezone": settings.timezone,
        "timestamp_utc": utc_now().isoformat(),
    }


@router.post("/notifications/flush", tags=["notifications"])
async def flush_notifications(request: Request, batch_size: int = 50) -> dict:
    async with AsyncSessionLocal() as session:
        service = NotificationsService(session)
        sent = await service.dispatch_pending(request.app.state.bot, batch_size=batch_size)
    return {"sent": sent}


@router.post("/telegram/webhook", tags=["telegram"])
async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str | None = Header(default=None),
) -> dict:
    if not verify_webhook_secret(x_telegram_bot_api_secret_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Telegram webhook secret token",
        )

    payload = await request.json()
    update = Update.model_validate(payload, context={"bot": request.app.state.bot})
    await request.app.state.dp.feed_update(request.app.state.bot, update)
    return {"ok": True}