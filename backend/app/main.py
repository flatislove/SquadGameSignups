from __future__ import annotations

import html
import json
import logging
from contextlib import asynccontextmanager
from typing import Any

from aiogram import Bot, Dispatcher, F, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.methods import TelegramMethod
from aiogram.types import Message, Update
from fastapi import FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import Field
from sqlalchemy import text

from backend.app.core.config import settings
from backend.app.core.errors import register_exception_handlers
from backend.app.core.security import verify_webhook_secret
from backend.app.core.time import utc_now
from backend.app.db.session import AsyncSessionLocal, Base, dispose_db_engine, engine
from backend.app.domains.announcements import models as announcements_models
from backend.app.domains.announcements.router import router as announcements_router
from backend.app.domains.auth import models as auth_models
from backend.app.domains.auth.router import router as auth_router
from backend.app.domains.communities import models as communities_models
from backend.app.domains.communities.router import router as communities_router
from backend.app.domains.finance import models as finance_models
from backend.app.domains.finance.router import router as finance_router
from backend.app.domains.games import models as games_models
from backend.app.domains.games.router import router as games_router
from backend.app.domains.notifications import models as notifications_models
from backend.app.domains.notifications.service import NotificationsService

logger = logging.getLogger("squad.bot.render")

_ = (
    announcements_models,
    auth_models,
    communities_models,
    finance_models,
    games_models,
    notifications_models,
)


class _SendRichMessage(TelegramMethod[dict[str, Any]]):
    __returning__ = dict[str, Any]
    __api_method__ = "sendRichMessage"

    chat_id: int | str
    rich_message: str
    message_thread_id: int | None = Field(default=None)
    disable_notification: bool | None = Field(default=None)
    protect_content: bool | None = Field(default=None)


def _build_demo_rich_html_table() -> str:
    rows = [
        ("Смена", "Локация", "Формат", "Статус"),
        ("Утро (08:00)", "Зал «Восход»", "Разминка и подача", "Подтверждено"),
        ("День (13:30)", "Площадка «Север»", "Тактика и приём", "В очереди"),
        ("Вечер (19:00)", "Арена «Юг»", "Контрольный сет", "Отменено"),
    ]

    tr_items: list[str] = []
    for row_idx, row in enumerate(rows):
        tag = "th" if row_idx == 0 else "td"
        cells_html = []
        for col_idx, val in enumerate(row):
            align = "left" if col_idx in (0, 1, 2) else "center"
            escaped = html.escape(val)
            cells_html.append(f'<{tag} align="{align}">{escaped}</{tag}>')
        tr_items.append("<tr>" + "".join(cells_html) + "</tr>")

    return (
        "<h3>Тестовая Rich-таблица</h3>"
        '<table bordered="true" striped="true">'
        + "".join(tr_items)
        + "</table>"
    )


def _build_demo_pre_fallback() -> str:
    return (
        "<b>Тестовая таблица (fallback)</b>\n"
        "<pre>"
        "Смена         | Локация          | Статус\n"
        "--------------+------------------+-------------\n"
        "Утро (08:00)  | Зал «Восход»     | Подтверждено\n"
        "День (13:30)  | Площадка «Север» | В очереди\n"
        "Вечер (19:00) | Арена «Юг»      | Отменено"
        "</pre>"
    )


def _build_rich_table_test_router() -> Router:
    router = Router(name="test_777_rich_table")

    @router.message(F.text == "777")
    async def on_777(message: Message) -> None:
        user_id = message.from_user.id if message.from_user else None
        username = message.from_user.username if message.from_user else None
        chat_id = message.chat.id

        logger.info(
            "INCOMING_MSG | msg_id=%s chat_id=%s user_id=%s username=%s text=%r",
            message.message_id,
            chat_id,
            user_id,
            username,
            message.text,
        )

        rich_html = _build_demo_rich_html_table()
        rich_message_payload: dict[str, Any] = {"html": rich_html}

        logger.info(
            "RENDER_START | msg_id=%s chat_id=%s strategy=sendRichMessage_html payload=%s",
            message.message_id,
            chat_id,
            json.dumps(rich_message_payload, ensure_ascii=False),
        )

        try:
            method_call = _SendRichMessage(
                chat_id=chat_id,
                rich_message=json.dumps(rich_message_payload, ensure_ascii=False),
            )
            raw_res = await message.bot.session.make_request(message.bot, method_call)
            sent_id = raw_res.get("message_id") if isinstance(raw_res, dict) else None
            logger.info(
                "RENDER_OK | trigger_msg_id=%s sent_msg_id=%s chat_id=%s strategy=sendRichMessage_html raw_res=%s",
                message.message_id,
                sent_id,
                chat_id,
                raw_res,
            )
            return
        except Exception as exc:
            logger.warning(
                "RENDER_FALLBACK | trigger_msg_id=%s chat_id=%s strategy=html_pre reason=%r",
                message.message_id,
                chat_id,
                exc,
            )

        fallback_html = _build_demo_pre_fallback()
        sent = await message.answer(fallback_html, parse_mode=ParseMode.HTML)
        logger.info(
            "RENDER_OK | trigger_msg_id=%s sent_msg_id=%s chat_id=%s strategy=html_pre rendered_text=%r",
            message.message_id,
            sent.message_id,
            chat_id,
            fallback_html,
        )

    return router


def create_bot_and_dispatcher() -> tuple[Bot, Dispatcher]:
    bot = Bot(
        token=settings.bot_token,
        default=DefaultBotProperties(parse_mode=ParseMode.HTML),
    )
    dp = Dispatcher()
    dp.include_router(_build_rich_table_test_router())
    return bot, dp


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not logging.getLogger().handlers:
        logging.basicConfig(
            level=logging.INFO,
            format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
        )
    logger.setLevel(logging.INFO)

    bot, dp = create_bot_and_dispatcher()
    app.state.bot = bot
    app.state.dp = dp

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    try:
        yield
    finally:
        await bot.session.close()
        await dispose_db_engine()


def create_app() -> FastAPI:
    app = FastAPI(
        title="SquadGameSignups API",
        version="0.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)

    app.include_router(auth_router)
    app.include_router(communities_router)
    app.include_router(games_router)
    app.include_router(finance_router)
    app.include_router(announcements_router)

    @app.get("/health", tags=["system"])
    async def healthcheck() -> dict:
        async with AsyncSessionLocal() as session:
            await session.execute(text("SELECT 1"))
        return {
            "status": "ok",
            "timezone": settings.timezone,
            "timestamp_utc": utc_now().isoformat(),
        }

    @app.post("/notifications/flush", tags=["notifications"])
    async def flush_notifications(request: Request, batch_size: int = 50) -> dict:
        async with AsyncSessionLocal() as session:
            service = NotificationsService(session)
            sent = await service.dispatch_pending(request.app.state.bot, batch_size=batch_size)
        return {"sent": sent}

    @app.post("/telegram/webhook", tags=["telegram"])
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

    return app


app = create_app()