from __future__ import annotations

import asyncio
import html
import logging
from collections import defaultdict
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

from aiogram import Bot, Dispatcher, F, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.methods import SendRichMessage
from aiogram.types import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    InputMediaPhoto,
    InputRichMessage,
    Message,
    Update,
)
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
    reply_markup: InlineKeyboardMarkup | None = None,
    tag: str = "item",
) -> None:
    try:
        method_call = SendRichMessage(
            chat_id=chat_id,
            rich_message=InputRichMessage(html=rich_html),
            reply_markup=reply_markup,
        )
        sent_msg = await bot(method_call)
        sent_id = getattr(sent_msg, "message_id", None)
        logger.info("RICH_SEND_OK | tag=%s chat_id=%s sent_msg_id=%s", tag, chat_id, sent_id)
        return
    except Exception as exc:
        logger.warning("RICH_SEND_ERR | tag=%s chat_id=%s reason=%r", tag, chat_id, exc)

    sent = await bot.send_message(
        chat_id=chat_id,
        text=fallback_html if fallback_html is not None else rich_html,
        parse_mode=ParseMode.HTML,
        reply_markup=reply_markup,
    )
    logger.info("HTML_FALLBACK_OK | tag=%s chat_id=%s sent_msg_id=%s", tag, chat_id, sent.message_id)


def _render_html_table(
    caption: str,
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
        f"<table{b_attr}{s_attr}>"
        f"<caption>{html.escape(caption)}</caption>"
        f"<tr>{header_cells}</tr>"
        f"{''.join(body_rows)}"
        f"</table>"
    )


def _build_777_separate_messages() -> list[tuple[str, str, InlineKeyboardMarkup | None]]:
    table_1 = _render_html_table(
        caption="Таблица 1. Расписание смен",
        headers=["Смена", "Зал", "Статус"],
        rows=[
            ["Утро (08:00)", "Зал «Восход»", "Ок"],
            ["День (13:30)", "Площадка «Север»", "Очередь"],
            ["Вечер (19:00)", "Арена «Юг»", "Отмена"],
        ],
        alignments=["left", "left", "center"],
    )

    table_2 = _render_html_table(
        caption="Таблица 2. Метрики сессии",
        headers=["Показатель", "План", "Факт", "Δ"],
        rows=[
            ["Подачи в цель", "120", "134", "+14"],
            ["Приём в зону", "95", "88", "-7"],
            ["Блоки за сет", "12", "15", "+3"],
        ],
        alignments=["left", "right", "right", "right"],
    )

    table_3 = _render_html_table(
        caption="Таблица 3. Инвентарь",
        headers=["Позиция", "Кол-во", "Состояние"],
        rows=[
            ["Мячи игровые", "6", "Готово"],
            ["Манишки командные", "18", "Готово"],
            ["Аптечка и лёд", "1", "Проверено"],
        ],
        alignments=["left", "center", "center"],
    )

    headings_and_inline = (
        "<h4>Заголовок, разделитель и форматирование</h4>"
        "<p>Обычный абзац с <b>жирным</b>, <i>курсивом</i>, <u>подчёркнутым</u>, "
        "<s>зачёркнутым</s>, <span class=\"tg-spoiler\">спойлером</span>, "
        "<code>inline_code</code>, H<sub>2</sub>O и x<sup>2</sup>.</p>"
        "<hr>"
    )

    lists_msg = (
        "<h4>Списки</h4>"
        "<ul>"
        "<li>Разминка суставов и стоп</li>"
        "<li>Отработка приёма по линиям</li>"
        "<li>Игровые розыгрыши на счёт</li>"
        "</ul>"
        "<ol>"
        "<li>Сбор и разминка (15 мин)</li>"
        "<li>Балансировка составов</li>"
        "<li>Игровые сеты</li>"
        "</ol>"
    )

    task_list_msg = (
        "<h4>Список задач</h4>"
        "<ul>"
        "<li>[x] Проверить сетку и разметку</li>"
        "<li>[x] Сверить список участников</li>"
        "<li>[ ] Сформировать итоговый отчёт</li>"
        "</ul>"
    )

    collapsible_msg = (
        "<details>"
        "<summary>Раскрывающийся блок (нажмите для раскрытия)</summary>"
        "<p>Детальный регламент, примечания по площадке и технические заметки.</p>"
        "<blockquote>Цитата и примечание к сессии.</blockquote>"
        "</details>"
    )

    latex_msg = (
        "<h4>LaTeX-формулы</h4>"
        "<p>Строчная формула: $\\Delta R = \\mu_1 - \\mu_2$.</p>"
        "$$\\eta = \\frac{K - E}{A}$$"
    )

    map_msg = (
        "<h4>Карта площадки</h4>"
        '<tg-map lat="43.2389" long="76.8897" zoom="13"/>'
    )

    media_and_footnotes_msg = (
        "<h4>Медиаблоки, коллажи и сноски</h4>"
        "<p>Поддержка блоков для фото, видео, документов и аудио с подписями, "
        "коллажей, якорей и сносок[^1].</p>"
        "<p>[^1]: Примечание в сноске к публикации.</p>"
    )

    buttons_kb = InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(text="Записаться", callback_data="demo:join"),
                InlineKeyboardButton(text="Составы", callback_data="demo:rosters"),
            ]
        ]
    )
    buttons_msg = (
        "<h4>Кнопки в сообщении</h4>"
        "<p>Интерактивные кнопки прямо в сообщении.</p>"
    )

    ephemeral_msg = (
        "<h4>Эфемерные сообщения</h4>"
        "<p>Персонализированные и временные подсказки внутри чата или канала.</p>"
    )

    return [
        ("table_1", table_1, None),
        ("table_2", table_2, None),
        ("table_3", table_3, None),
        ("headings_inline", headings_and_inline, None),
        ("lists", lists_msg, None),
        ("task_list", task_list_msg, None),
        ("collapsible", collapsible_msg, None),
        ("latex", latex_msg, None),
        ("map", map_msg, None),
        ("media_footnotes", media_and_footnotes_msg, None),
        ("buttons", buttons_msg, buttons_kb),
        ("ephemeral", ephemeral_msg, None),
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

        for tag, content_html, kb in _build_777_separate_messages():
            await _send_rich_or_html(
                bot=message.bot,
                chat_id=chat_id,
                rich_html=content_html,
                fallback_html=content_html,
                reply_markup=kb,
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

        # 1. Пробуем нативный Rich Message со слайд-шоу через InputRichMessage
        try:
            from aiogram.types import InputRichBlockPhoto, InputRichBlockSlideshow

            slideshow_block = InputRichBlockSlideshow(
                blocks=[InputRichBlockPhoto(photo=fid) for fid in file_ids]
            )
            sent_rich = await bot(
                SendRichMessage(
                    chat_id=chat_id,
                    rich_message=InputRichMessage(blocks=[slideshow_block]),
                )
            )
            logger.info(
                "SLIDESHOW_RICH_BLOCKS_OK | chat_id=%s sent_msg_id=%s count=%d",
                chat_id,
                getattr(sent_rich, "message_id", None),
                len(file_ids),
            )
            return
        except Exception as exc_blocks:
            logger.warning("SLIDESHOW_RICH_BLOCKS_ERR | chat_id=%s reason=%r", chat_id, exc_blocks)

        # 2. Пробуем Rich HTML со слайд-шоу и media-элементами tg://photo?id=...
        try:
            from aiogram.types import InputMediaPhoto as RichInputMediaPhoto, InputRichMessageMedia

            media_items = [
                InputRichMessageMedia(
                    id=f"slide_{idx}",
                    media=RichInputMediaPhoto(media=fid),
                )
                for idx, fid in enumerate(file_ids)
            ]
            tags_html = "".join(
                f'<img src="tg://photo?id=slide_{idx}" />'
                for idx in range(len(file_ids))
            )
            rich_html = f"<tg-slideshow>{tags_html}</tg-slideshow>"
            sent_rich_html = await bot(
                SendRichMessage(
                    chat_id=chat_id,
                    rich_message=InputRichMessage(html=rich_html, media=media_items),
                )
            )
            logger.info(
                "SLIDESHOW_RICH_HTML_OK | chat_id=%s sent_msg_id=%s count=%d",
                chat_id,
                getattr(sent_rich_html, "message_id", None),
                len(file_ids),
            )
            return
        except Exception as exc_html:
            logger.warning("SLIDESHOW_RICH_HTML_ERR | chat_id=%s reason=%r", chat_id, exc_html)

        # 3. Fallback: отправляем все выбранные фото пачкой через sendMediaGroup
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