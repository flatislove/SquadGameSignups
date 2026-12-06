from __future__ import annotations

from contextlib import asynccontextmanager

from aiogram import Bot, Dispatcher, F, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import MessageEntityType, ParseMode
from aiogram.types import Message, MessageEntity, Update
from fastapi import FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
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

_ = (
    announcements_models,
    auth_models,
    communities_models,
    finance_models,
    games_models,
    notifications_models,
)


def _build_rich_table_test_router() -> Router:
    router = Router(name="test_777_rich_table")

    @router.message(F.text == "777")
    async def on_777(message: Message) -> None:
        table_entity_type = next(
            (
                member
                for member in MessageEntityType
                if "table" in member.value.lower() or "rich" in member.value.lower()
            ),
            None,
        )

        # Формируем текст и смещения в UTF-16 code units (как требует Telegram Bot API)
        header_line = "Команда | Очки"
        row_1 = "Команда 1 | 18"
        row_2 = "Команда 2 | 15"
        body_text = f"{header_line}\n{row_1}\n{row_2}"

        entities: list[MessageEntity] = []
        if table_entity_type is not None:
            offset = len(body_text.encode("utf-16-le")) // 2
            length = len(body_text.encode("utf-16-le")) // 2
            entities.append(
                MessageEntity(
                    type=table_entity_type,
                    offset=0,
                    length=length,
                )
            )
            await message.answer(body_text, entities=entities, parse_mode=None)
            return

        available_types = ", ".join(m.value for m in MessageEntityType)
        await message.answer(
            f"{body_text}\n\n[debug] Table/Rich entity not found in MessageEntityType: {available_types}",
            parse_mode=None,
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