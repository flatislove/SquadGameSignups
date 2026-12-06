from __future__ import annotations

import asyncio
import html
import json
import logging
from collections import defaultdict
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import Any

from aiogram import Bot, Dispatcher, F, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.methods import TelegramMethod
from aiogram.types import InputMediaPhoto, Message, Update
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

GROUP_DEBOUNCE_SECONDS = 0.8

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


@dataclass
class _MediaBatch:
    file_ids: list[str] = field(default_factory=list)
    trigger_msg_id: int = 0
    flush_task: asyncio.Task[None] | None = None


async def _send_rich_or_html(
    bot: Bot,
    chat_id: int,
    rich_html: str,
    fallback_html: str | None = None,
    tag: str = "item",
) -> None:
    payload = {"html": rich_html}
    try:
        method_call = _SendRichMessage(
            chat_id=chat_id,
            rich_message=json.dumps(payload, ensure_ascii=False),
        )
        raw_res = await bot.session.make_request(bot, method_call)
        sent_id = raw_res.get("message_id") if isinstance(raw_res, dict) else None
        logger.info("RICH_SEND_OK | tag=%s chat_id=%s sent_msg_id=%s", tag, chat_id, sent_id)
        return
    except Exception as exc:
        logger.warning("RICH_SEND_ERR | tag=%s chat_id=%s reason=%r", tag, chat_id, exc)

    sent = await bot.send_message(
        chat_id=chat_id,
        text=fallback_html if fallback_html is not None else rich_html,
        parse_mode=ParseMode.HTML,
    )
    logger.info("HTML_FALLBACK_OK | tag=%s chat_id=%s sent_msg_id=%s", tag, chat_id, sent.message_id)


def _render_html_table(
    title: str,
    headers: list[str],
    rows: list[list[str]],
    alignments: list[str] | None = None,
    bordered: bool = True,
    striped: bool = True,
) -> str:
    aligns = alignments or ["left"] * len(headers)
    b_attr = ' bordered="true"' if bordered else ""
    s_attr = ' striped="true"' if striped else ""

    header_cells = "".join(
        f'<th align="{aligns[idx] if idx < len(aligns) else "left"}">{html.escape(col)}</th>'
        for idx, col in enumerate(headers)
    )
    body_rows: list[str] = []
    for row in rows:
        cells = "".join(
            f'<td align="{aligns[idx] if idx < len(aligns) else "left"}">{html.escape(val)}</td>'
            for idx, val in enumerate(row)
        )
        body_rows.append(f"<tr>{cells}</tr>")

    return (
        f"<b>{html.escape(title)}</b>"
        f"<table{b_attr}{s_attr}><tr>{header_cells}</tr>{''.join(body_rows)}</table>"
    )


def _build_777_separate_messages() -> list[tuple[str, str]]:
    table_1 = _render_html_table(
        title="Таблица 1. Расписание смен",
        headers=["Смена", "Зал", "Статус"],
        rows=[
            ["Утро (08:00)", "Зал «Восход»", "Ок"],
            ["День (13:30)", "Площадка «Север»", "Очередь"],
            ["Вечер (19:00)", "Арена «Юг»", "Отмена"],
        ],
        alignments=["left", "left", "center"],
    )

    table_2 = _render_html_table(
        title="Таблица 2. Метрики сессии",
        headers=["Показатель", "План", "Факт", "Δ"],
        rows=[
            ["Подачи в цель", "120", "134", "+14"],
            ["Приём в зону", "95", "88", "-7"],
            ["Блоки за сет", "12", "15", "+3"],
        ],
        alignments=["left", "right", "right", "right"],
    )

    table_3 = _render_html_table(
        title="Таблица 3. Инвентарь",
        headers=["Позиция", "Кол-во", "Состояние"],
        rows=[
            ["Мячи игровые", "6", "Готово"],
            ["Манишки командные", "18", "Готово"],
            ["Аптечка и лёд", "1", "Проверено"],
        ],
        alignments=["left", "center", "center"],
    )

    lists_msg = (
        "<b>Списки</b>\n"
        "• Разминка суставов и стоп\n"
        "• Отработка приёма по линиям\n"
        "• Игровые розыгрыши на счёт"
    )

    checklist_msg = (
        "<b>Чек-лист подготовки</b>\n"
        "☑ Проверить разметку и сетку\n"
        "☑ Сверить список участников\n"
        "☐ Подготовить финальный отчёт"
    )

    expandable_msg = (
        "<blockquote expandable>"
        "<b>Раскрывающийся блок</b>\n"
        "Детальный регламент, примечания по залу и технические заметки."
        "</blockquote>"
    )

    latex_msg = (
        "<b>LaTeX-формулы</b>\n"
        "Эффективность атаки: <code>\\eta = \\frac{K - E}{A}</code>\n"
        "Баланс рейтинга: <code>\\Delta R = \\mu_1 - \\mu_2</code>"
    )

    media_msg = "<b>Медиа и HTML-виджеты</b>\nВстроенные медиаблоки и виджеты на HTML."
    buttons_msg = "<b>Кнопки в Rich Messages</b>\nИнтерактивные кнопки внутри Rich-сообщения."
    drafts_msg = "<b>Черновики</b>\nСохранение и доработка черновиков публикаций перед отправкой."
    guest_tags_msg = "<b>Гостевой режим и теги участников</b>\nРазметка гостей, ролей и тегов участников."

    return [
        ("table_1", table_1),
        ("table_2", table_2),
        ("table_3", table_3),
        ("lists", lists_msg),
        ("checklist", checklist_msg),
        ("expandable", expandable_msg),
        ("latex", latex_msg),
        ("media", media_msg),
        ("buttons", buttons_msg),
        ("drafts", drafts_msg),
        ("guest_tags", guest_tags_msg),
    ]


def _build_rich_table_test_router() -> Router:
    router = Router(name="test_777_rich_table")

    @router.message(F.text == "777")
    async def on_777(message: Message) -> None:
        chat_id = message.chat.id
        logger.info(
            "INCOMING_777 | msg_id=%s chat_id=%s user_id=%s",
            message.message_id,
            chat_id,
            message.from_user.id if message.from_user else None,
        )

        for tag, content_html in _build_777_separate_messages():
            await _send_rich_or_html(
                bot=message.bot,
                chat_id=chat_id,
                rich_html=content_html,
                fallback_html=content_html,
                tag=tag,
            )
            await asyncio.sleep(0.15)

    return router


def _build_slideshow_router() -> Router:
    router = Router(name="slideshow_batch")
    batches: dict[tuple[int, str], _MediaBatch] = defaultdict(_MediaBatch)
    locks: dict[tuple[int, str], asyncio.Lock] = defaultdict(asyncio.Lock)

    async def _publish_batch(bot: Bot, chat_id: int, trigger_msg_id: int, file_ids: list[str]) -> None:
        if not file_ids:
            return

        logger.info(
            "SLIDESHOW_START | trigger_msg_id=%s chat_id=%s count=%d files=%s",
            trigger_msg_id,
            chat_id,
            len(file_ids),
            file_ids,
        )

        # Пробуем Rich Message с блоком slideshow и медиа
        blocks_payload = {
            "blocks": [
                {
                    "type": "slideshow",
                    "items": [{"type": "photo", "file_id": fid} for fid in file_ids],
                }
            ]
        }
        try:
            method_blocks = _SendRichMessage(
                chat_id=chat_id,
                rich_message=json.dumps(blocks_payload, ensure_ascii=False),
            )
            raw_res = await bot.session.make_request(bot, method_blocks)
            logger.info("SLIDESHOW_RICH_OK | chat_id=%s raw_res=%s", chat_id, raw_res)
            return
        except Exception as exc:
            logger.warning("SLIDESHOW_RICH_ERR | chat_id=%s reason=%r", chat_id, exc)

        # Отправляем все выбранные фото пачкой через sendMediaGroup
        media_group = [
            InputMediaPhoto(
                media=fid,
                caption=f"Слайд-шоу ({len(file_ids)} фото)" if idx == 0 else None,
            )
            for idx, fid in enumerate(file_ids)
        ]
        sent_msgs = await bot.send_media_group(chat_id=chat_id, media=media_group)
        logger.info(
            "SLIDESHOW_GROUP_OK | chat_id=%s count=%d msg_ids=%s",
            chat_id,
            len(sent_msgs),
            [m.message_id for m in sent_msgs],
        )

    async def _flush_after_debounce(bot: Bot, key: tuple[int, str]) -> None:
        try:
            await asyncio.sleep(GROUP_DEBOUNCE_SECONDS)
            async with locks[key]:
                batch = batches.pop(key, None)
                if batch is None or not batch.file_ids:
                    return
                file_ids = batch.file_ids
                trigger_msg_id = batch.trigger_msg_id

            chat_id, _ = key
            await _publish_batch(bot, chat_id, trigger_msg_id, file_ids)
        except asyncio.CancelledError:
            return

    @router.message(F.photo)
    async def on_photo(message: Message) -> None:
        if not message.photo:
            return

        chat_id = message.chat.id
        best_photo = message.photo[-1]
        group_key = (chat_id, message.media_group_id or f"single:{message.message_id}")

        logger.info(
            "INCOMING_PHOTO | msg_id=%s chat_id=%s media_group_id=%s file_id=%s",
            message.message_id,
            chat_id,
            message.media_group_id,
            best_photo.file_id,
        )

        async with locks[group_key]:
            batch = batches[group_key]
            if not batch.file_ids:
                batch.trigger_msg_id = message.message_id
            batch.file_ids.append(best_photo.file_id)

            if batch.flush_task and not batch.flush_task.done():
                batch.flush_task.cancel()
            batch.flush_task = asyncio.create_task(_flush_after_debounce(message.bot, group_key))

    return router


def create_bot_and_dispatcher() -> tuple[Bot, Dispatcher]:
    bot = Bot(
        token=settings.bot_token,
        default=DefaultBotProperties(parse_mode=ParseMode.HTML),
    )
    dp = Dispatcher()
    dp.include_router(_build_rich_table_test_router())
    dp.include_router(_build_slideshow_router())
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