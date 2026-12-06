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


def _render_html_table(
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

    return f"<table{b_attr}{s_attr}><tr>{header_cells}</tr>{''.join(body_rows)}</table>"


def _build_rich_post_html() -> str:
    table_1 = _render_html_table(
        headers=["Смена", "Локация", "Формат", "Статус"],
        rows=[
            ["Утро (08:00)", "Зал «Восход»", "Разминка и подача", "Подтверждено"],
            ["День (13:30)", "Площадка «Север»", "Тактика и приём", "В очереди"],
            ["Вечер (19:00)", "Арена «Юг»", "Контрольный сет", "Отменено"],
        ],
        alignments=["left", "left", "left", "center"],
    )

    table_2 = _render_html_table(
        headers=["Показатель", "План", "Факт", "Отклонение"],
        rows=[
            ["Подачи в цель", "120", "134", "+14"],
            ["Приём в зону", "95", "88", "-7"],
            ["Блоки за сет", "12", "15", "+3"],
        ],
        alignments=["left", "right", "right", "right"],
    )

    table_3 = _render_html_table(
        headers=["Позиция", "Кол-во", "Состояние"],
        rows=[
            ["Мячи игровые", "6", "Готово"],
            ["Манишки командные", "18", "Готово"],
            ["Аптечка и лед", "1", "Проверено"],
        ],
        alignments=["left", "center", "center"],
    )

    lists_block = (
        "<b>Списки</b>\n"
        "• Разминка суставов и стоп\n"
        "• Отработка приёма по линиям\n"
        "• Игровые розыгрыши на счёт"
    )

    checklist_block = (
        "<b>Чек-лист подготовки</b>\n"
        "☑ Проверить разметку и сетку\n"
        "☑ Сверить список участников\n"
        "☐ Подготовить финальный отчёт"
    )

    expandable_block = (
        "<blockquote expandable>"
        "<b>Раскрывающийся блок (детали)</b>\n"
        "Внутри можно спрятать длинные регламенты, примечания по залу или технические заметки, "
        "чтобы не перегружать основной пост."
        "</blockquote>"
    )

    latex_block = (
        "<b>LaTeX-формулы</b>\n"
        "Эффективность атаки: <code>\\eta = \\frac{K - E}{A}</code>, "
        "баланс рейтинга: <code>\\Delta R = \\mu_1 - \\mu_2</code>"
    )

    media_and_buttons_block = (
        "<b>Медиа, кнопки и новые возможности Bot API</b>\n"
        "• <b>Медиа и HTML-виджеты:</b> в Rich Messages поддерживаются встроенные медиаблоки и виджеты на HTML.\n"
        "• <b>Кнопки в Rich Messages:</b> интерактивные кнопки прямо внутри Rich-сообщения.\n"
        "• <b>Черновики:</b> сохранение и доработка черновиков публикаций перед отправкой.\n"
        "• <b>Гостевой режим и теги участников:</b> удобная разметка гостей, ролей и упоминаний участников."
    )

    return (
        "<h3>Пост с 3 таблицами и фичами Rich Messages</h3>"
        "<b>Таблица 1. Расписание смен</b>\n"
        f"{table_1}\n"
        "<b>Таблица 2. Метрики сессии</b>\n"
        f"{table_2}\n"
        "<b>Таблица 3. Инвентарь</b>\n"
        f"{table_3}\n"
        f"{lists_block}\n\n"
        f"{checklist_block}\n\n"
        f"{expandable_block}\n\n"
        f"{latex_block}\n\n"
        f"{media_and_buttons_block}"
    )


def _build_rich_post_blocks_payload() -> dict[str, Any]:
    return {
        "blocks": [
            {"type": "heading", "level": 3, "text": "Пост с 3 таблицами и фичами Rich Messages"},
            {"type": "paragraph", "text": "Таблица 1. Расписание смен"},
            {
                "type": "table",
                "bordered": True,
                "striped": True,
                "rows": [
                    {
                        "cells": [
                            {"type": "table_cell", "text": "Смена", "align": "left"},
                            {"type": "table_cell", "text": "Локация", "align": "left"},
                            {"type": "table_cell", "text": "Формат", "align": "left"},
                            {"type": "table_cell", "text": "Статус", "align": "center"},
                        ]
                    },
                    {
                        "cells": [
                            {"type": "table_cell", "text": "Утро (08:00)", "align": "left"},
                            {"type": "table_cell", "text": "Зал «Восход»", "align": "left"},
                            {"type": "table_cell", "text": "Разминка и подача", "align": "left"},
                            {"type": "table_cell", "text": "Подтверждено", "align": "center"},
                        ]
                    },
                    {
                        "cells": [
                            {"type": "table_cell", "text": "День (13:30)", "align": "left"},
                            {"type": "table_cell", "text": "Площадка «Север»", "align": "left"},
                            {"type": "table_cell", "text": "Тактика и приём", "align": "left"},
                            {"type": "table_cell", "text": "В очереди", "align": "center"},
                        ]
                    },
                ],
            },
            {"type": "paragraph", "text": "Таблица 2. Метрики сессии"},
            {
                "type": "table",
                "bordered": True,
                "striped": True,
                "rows": [
                    {
                        "cells": [
                            {"type": "table_cell", "text": "Показатель", "align": "left"},
                            {"type": "table_cell", "text": "План", "align": "right"},
                            {"type": "table_cell", "text": "Факт", "align": "right"},
                        ]
                    },
                    {
                        "cells": [
                            {"type": "table_cell", "text": "Подачи в цель", "align": "left"},
                            {"type": "table_cell", "text": "120", "align": "right"},
                            {"type": "table_cell", "text": "134", "align": "right"},
                        ]
                    },
                ],
            },
            {"type": "paragraph", "text": "Таблица 3. Инвентарь"},
            {
                "type": "table",
                "bordered": True,
                "striped": True,
                "rows": [
                    {
                        "cells": [
                            {"type": "table_cell", "text": "Позиция", "align": "left"},
                            {"type": "table_cell", "text": "Кол-во", "align": "center"},
                            {"type": "table_cell", "text": "Состояние", "align": "center"},
                        ]
                    },
                    {
                        "cells": [
                            {"type": "table_cell", "text": "Мячи игровые", "align": "left"},
                            {"type": "table_cell", "text": "6", "align": "center"},
                            {"type": "table_cell", "text": "Готово", "align": "center"},
                        ]
                    },
                ],
            },
            {
                "type": "list",
                "items": [
                    "Списки — структурированные пункты без лишнего шума",
                    "Чек-листы — отметка готовности задач и пунктов проверки",
                    "Раскрывающиеся блоки — сворачиваемые детали в посте",
                    "LaTeX — математические и статистические формулы",
                    "Медиа и HTML-виджеты — встроенные медиа и HTML-компоненты",
                    "Кнопки в Rich Messages — быстрые действия внутри сообщения",
                    "Черновики, гостевой режим и теги участников",
                ],
            },
            {
                "type": "latex",
                "expression": r"\eta = \frac{K - E}{A}",
            },
        ]
    }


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

        rich_html = _build_rich_post_html()
        html_payload: dict[str, Any] = {"html": rich_html}
        blocks_payload: dict[str, Any] = _build_rich_post_blocks_payload()

        logger.info(
            "RENDER_START | msg_id=%s chat_id=%s tables=3 strategy=sendRichMessage_html",
            message.message_id,
            chat_id,
        )

        try:
            method_call = _SendRichMessage(
                chat_id=chat_id,
                rich_message=json.dumps(html_payload, ensure_ascii=False),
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
        except Exception as exc_html:
            logger.warning(
                "RENDER_HTML_ERR | trigger_msg_id=%s chat_id=%s reason=%r",
                message.message_id,
                chat_id,
                exc_html,
            )

        try:
            method_blocks = _SendRichMessage(
                chat_id=chat_id,
                rich_message=json.dumps(blocks_payload, ensure_ascii=False),
            )
            raw_res = await message.bot.session.make_request(message.bot, method_blocks)
            sent_id = raw_res.get("message_id") if isinstance(raw_res, dict) else None
            logger.info(
                "RENDER_OK | trigger_msg_id=%s sent_msg_id=%s chat_id=%s strategy=sendRichMessage_blocks raw_res=%s",
                message.message_id,
                sent_id,
                chat_id,
                raw_res,
            )
            return
        except Exception as exc_blocks:
            logger.warning(
                "RENDER_FALLBACK | trigger_msg_id=%s chat_id=%s strategy=html reason=%r",
                message.message_id,
                chat_id,
                exc_blocks,
            )

        sent = await message.answer(rich_html, parse_mode=ParseMode.HTML)
        logger.info(
            "RENDER_OK | trigger_msg_id=%s sent_msg_id=%s chat_id=%s strategy=html_fallback",
            message.message_id,
            sent.message_id,
            chat_id,
        )

    return router


def _build_slideshow_rich_html(file_ids: list[str]) -> str:
    items = "".join(
        f'<tg-photo file-id="{html.escape(fid)}"></tg-photo>'
        for fid in file_ids
    )
    return f"<b>Слайд-шоу ({len(file_ids)} фото)</b><tg-slideshow>{items}</tg-slideshow>"


def _build_slideshow_blocks_payload(file_ids: list[str]) -> dict[str, Any]:
    return {
        "blocks": [
            {
                "type": "paragraph",
                "text": f"Слайд-шоу ({len(file_ids)} фото)",
            },
            {
                "type": "slideshow",
                "blocks": [
                    {
                        "type": "photo",
                        "photo": fid,
                    }
                    for fid in file_ids
                ],
            },
        ]
    }


def _build_slideshow_router() -> Router:
    router = Router(name="slideshow_batch")
    batches: dict[tuple[int, str], _MediaBatch] = defaultdict(_MediaBatch)
    locks: dict[tuple[int, str], asyncio.Lock] = defaultdict(asyncio.Lock)

    async def _publish_batch(bot: Any, chat_id: int, trigger_msg_id: int, file_ids: list[str]) -> None:
        if not file_ids:
            return

        html_payload = {"html": _build_slideshow_rich_html(file_ids)}
        blocks_payload = _build_slideshow_blocks_payload(file_ids)

        logger.info(
            "SLIDESHOW_RENDER_START | trigger_msg_id=%s chat_id=%s count=%d files=%s",
            trigger_msg_id,
            chat_id,
            len(file_ids),
            file_ids,
        )

        try:
            method_html = _SendRichMessage(
                chat_id=chat_id,
                rich_message=json.dumps(html_payload, ensure_ascii=False),
            )
            raw_res = await bot.session.make_request(bot, method_html)
            sent_id = raw_res.get("message_id") if isinstance(raw_res, dict) else None
            logger.info(
                "SLIDESHOW_OK | trigger_msg_id=%s sent_msg_id=%s chat_id=%s count=%d strategy=rich_html raw_res=%s",
                trigger_msg_id,
                sent_id,
                chat_id,
                len(file_ids),
                raw_res,
            )
            return
        except Exception as exc_html:
            logger.warning(
                "SLIDESHOW_HTML_ERR | trigger_msg_id=%s chat_id=%s count=%d reason=%r",
                trigger_msg_id,
                chat_id,
                len(file_ids),
                exc_html,
            )

        try:
            method_blocks = _SendRichMessage(
                chat_id=chat_id,
                rich_message=json.dumps(blocks_payload, ensure_ascii=False),
            )
            raw_res = await bot.session.make_request(bot, method_blocks)
            sent_id = raw_res.get("message_id") if isinstance(raw_res, dict) else None
            logger.info(
                "SLIDESHOW_OK | trigger_msg_id=%s sent_msg_id=%s chat_id=%s count=%d strategy=rich_blocks raw_res=%s",
                trigger_msg_id,
                sent_id,
                chat_id,
                len(file_ids),
                raw_res,
            )
            return
        except Exception as exc_blocks:
            logger.warning(
                "SLIDESHOW_BLOCKS_ERR | trigger_msg_id=%s chat_id=%s count=%d reason=%r",
                trigger_msg_id,
                chat_id,
                len(file_ids),
                exc_blocks,
            )

        media_group = [
            InputMediaPhoto(
                media=fid,
                caption=f"Слайд-шоу ({len(file_ids)} фото)" if idx == 0 else None,
            )
            for idx, fid in enumerate(file_ids)
        ]
        sent_msgs = await bot.send_media_group(chat_id=chat_id, media=media_group)
        sent_ids = [m.message_id for m in sent_msgs]
        logger.info(
            "SLIDESHOW_OK | trigger_msg_id=%s sent_msg_ids=%s chat_id=%s count=%d strategy=media_group_fallback",
            trigger_msg_id,
            sent_ids,
            chat_id,
            len(file_ids),
        )

    async def _flush_after_debounce(bot: Any, key: tuple[int, str]) -> None:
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
        user_id = message.from_user.id if message.from_user else None
        group_key = (chat_id, message.media_group_id or f"single:{message.message_id}")

        logger.info(
            "INCOMING_PHOTO | msg_id=%s chat_id=%s user_id=%s media_group_id=%s file_id=%s w=%s h=%s",
            message.message_id,
            chat_id,
            user_id,
            message.media_group_id,
            best_photo.file_id,
            best_photo.width,
            best_photo.height,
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