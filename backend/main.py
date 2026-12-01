from __future__ import annotations

import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from httpx import ConnectTimeout, PoolTimeout, ReadTimeout
from telegram import Update
from telegram.constants import ChatAction
from telegram.ext import (
    Application,
    ChatMemberHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)
from telegram.request import HTTPXRequest

from backend.core.config import settings
from backend.core.db import init_db
from backend.core.scheduler import init_scheduler, scheduler
from backend.core.telegram_gateway import telegram_gateway
from backend.modules.groups.router import start_command, track_chats
from backend.registry import register_all_routers

logging.basicConfig(
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    level=logging.INFO,
)
logger = logging.getLogger(__name__)

telegram_application: Application | None = None

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _resolve_doc_file(filename: str) -> Path:
    for candidate in (
        PROJECT_ROOT / "docs" / filename,
        Path("docs") / filename,
        Path(filename),
    ):
        if candidate.exists():
            return candidate
    return PROJECT_ROOT / "docs" / filename


RECEIPT_HTML_PATH = _resolve_doc_file("receipt.html")
LIVE_REPORT_HTML_PATH = _resolve_doc_file("live-report.html")


def _is_within_upload_limit(size_bytes: int | None) -> bool:
    if size_bytes is None:
        return True
    max_bytes = max(1, int(settings.MAX_UPLOAD_MB)) * 1024 * 1024
    return size_bytes <= max_bytes


async def _cleanup_telegram_app(app_instance: Application | None) -> None:
    if not app_instance:
        return
    with contextlib.suppress(Exception):
        if app_instance.updater and app_instance.updater.running:
            await app_instance.updater.stop()
    with contextlib.suppress(Exception):
        if app_instance.running:
            await app_instance.stop()
    with contextlib.suppress(Exception):
        await app_instance.shutdown()


async def _run_with_receipt_dynamics(
    bot,
    chat_id: int,
    coro,
    action: ChatAction = ChatAction.UPLOAD_DOCUMENT,
):
    status_msg = None
    with contextlib.suppress(Exception):
        await bot.send_chat_action(chat_id=chat_id, action=action)
        status_msg = await bot.send_message(chat_id=chat_id, text="Проверка чека")

    stop_event = asyncio.Event()

    async def _animate() -> None:
        frames = (
            "Проверка чека",
            "Проверка чека.",
            "Проверка чека..",
            "Проверка чека...",
        )
        idx = 0
        elapsed = 0.0
        while not stop_event.is_set():
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=1.3)
                break
            except asyncio.TimeoutError:
                pass
            if stop_event.is_set():
                break
            elapsed += 1.3
            idx = (idx + 1) % len(frames)

            if status_msg is not None:
                with contextlib.suppress(Exception):
                    await bot.edit_message_text(
                        chat_id=chat_id,
                        message_id=status_msg.message_id,
                        text=frames[idx],
                    )

            if elapsed >= 3.9:
                elapsed = 0.0
                with contextlib.suppress(Exception):
                    await bot.send_chat_action(chat_id=chat_id, action=action)

    anim_task = asyncio.create_task(_animate())
    try:
        return await coro
    finally:
        stop_event.set()
        anim_task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await anim_task
        if status_msg is not None:
            with contextlib.suppress(Exception):
                await bot.delete_message(chat_id=chat_id, message_id=status_msg.message_id)


async def handle_private_receipt(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    chat = update.effective_chat
    if not message or not chat:
        return

    raw_text: str | None = None
    pdf_bytes: bytes | None = None
    image_bytes: bytes | None = None
    chat_action = ChatAction.UPLOAD_DOCUMENT

    if message.document:
        doc = message.document
        if not _is_within_upload_limit(doc.file_size):
            await message.reply_text("Файл слишком большой для проверки.")
            return
        file_name = (doc.file_name or "").lower()
        mime_type = (doc.mime_type or "").lower()
        tg_file = await doc.get_file()
        data = bytes(await tg_file.download_as_bytearray())
        if not _is_within_upload_limit(len(data)):
            await message.reply_text("Файл слишком большой для проверки.")
            return
        if file_name.endswith(".pdf") or "pdf" in mime_type or data.startswith(b"%PDF"):
            pdf_bytes = data
        elif "image/" in mime_type or file_name.endswith((".png", ".jpg", ".jpeg", ".webp")):
            image_bytes = data
        else:
            await message.reply_text(
                "Неподдерживаемый формат файла. Отправьте чек в виде фото, PDF или текста."
            )
            return
    elif message.photo:
        photo = message.photo[-1]
        if not _is_within_upload_limit(photo.file_size):
            await message.reply_text("Фото слишком большое для проверки.")
            return
        tg_file = await photo.get_file()
        image_bytes = bytes(await tg_file.download_as_bytearray())
        if not _is_within_upload_limit(len(image_bytes)):
            await message.reply_text("Фото слишком большое для проверки.")
            return
    elif message.text:
        raw_text = message.text
        chat_action = ChatAction.TYPING

    if raw_text is None and pdf_bytes is None and image_bytes is None:
        return

    await _run_with_receipt_dynamics(
        bot=context.bot,
        chat_id=chat.id,
        action=chat_action,
        coro=telegram_gateway.send_receipt_result(
            chat_id=chat.id,
            raw_text=raw_text,
            pdf_bytes=pdf_bytes,
            image_bytes=image_bytes,
        ),
    )


async def bot_error_handler(update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
    logger.exception("Unhandled Telegram bot error: %s", context.error)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global telegram_application
    logger.info("==> Starting FastAPI application & Telegram Bot lifespan...")

    init_db()
    init_scheduler()

    if settings.BOT_TOKEN:
        max_retries = 3
        started = False
        for attempt in range(max_retries):
            telegram_request = HTTPXRequest(
                connect_timeout=15.0,
                read_timeout=25.0,
                write_timeout=15.0,
                pool_timeout=15.0,
            )
            candidate_app = (
                Application.builder()
                .token(settings.BOT_TOKEN)
                .request(telegram_request)
                .build()
            )
            candidate_app.add_handler(
                CommandHandler("start", start_command, filters=filters.ChatType.PRIVATE)
            )
            candidate_app.add_handler(
                ChatMemberHandler(track_chats, ChatMemberHandler.MY_CHAT_MEMBER)
            )
            candidate_app.add_handler(
                MessageHandler(
                    filters.ChatType.PRIVATE
                    & ~filters.COMMAND
                    & (filters.TEXT | filters.Document.ALL | filters.PHOTO),
                    handle_private_receipt,
                )
            )
            candidate_app.add_error_handler(bot_error_handler)

            try:
                await candidate_app.initialize()
                await candidate_app.start()

                if candidate_app.updater:
                    await candidate_app.updater.start_polling(
                        allowed_updates=["message", "my_chat_member"]
                    )

                telegram_application = candidate_app
                telegram_gateway.set_bot(candidate_app.bot)
                started = True
                logger.info("==> Telegram Bot successfully started via polling in FastAPI lifespan")
                break
            except (ReadTimeout, ConnectTimeout, PoolTimeout, Exception) as e:
                logger.warning(
                    "⚠️ Telegram bot startup attempt %s failed: %s. Retrying in 5 seconds...",
                    attempt + 1,
                    e,
                )
                await _cleanup_telegram_app(candidate_app)
                if attempt == max_retries - 1:
                    logger.error("❌ Failed to start Telegram bot after max retries.")
                else:
                    await asyncio.sleep(5)

        if not started:
            telegram_application = None
    else:
        logger.warning("⚠️ BOT_TOKEN is not set. Telegram bot will not start.")

    yield

    logger.info("==> Shutting down FastAPI application & Telegram Bot...")
    with contextlib.suppress(Exception):
        telegram_gateway.set_bot(None)
    await _cleanup_telegram_app(telegram_application)
    telegram_application = None
    if scheduler.running:
        scheduler.shutdown()


app = FastAPI(
    title="SquadGameSignups API",
    version="2.0.0",
    lifespan=lifespan,
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    raw_body = await request.body()
    logger.warning(
        "422 Validation Error on %s %s | body=%s | errors=%s",
        request.method,
        request.url.path,
        raw_body.decode("utf-8", errors="replace"),
        exc.errors(),
    )
    return JSONResponse(status_code=422, content={"detail": exc.errors()})


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

register_all_routers(app)


@app.get("/receipt.html")
async def serve_receipt_html():
    if RECEIPT_HTML_PATH.exists():
        return FileResponse(RECEIPT_HTML_PATH, media_type="text/html; charset=utf-8")
    return JSONResponse(status_code=404, content={"detail": "receipt.html not found"})


@app.get("/live-report.html")
@app.get("/live/{game_id}")
async def serve_live_report_html(game_id: str | None = None):
    if LIVE_REPORT_HTML_PATH.exists():
        return FileResponse(LIVE_REPORT_HTML_PATH, media_type="text/html; charset=utf-8")
    return JSONResponse(status_code=404, content={"detail": "live-report.html not found"})


@app.get("/ping")
async def ping():
    return {"status": "alive", "service": "SquadGameSignups backend"}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "backend.main:app",
        host=settings.SERVER_HOST,
        port=settings.SERVER_PORT,
        reload=False,
    )