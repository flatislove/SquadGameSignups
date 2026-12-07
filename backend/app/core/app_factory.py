# from __future__ import annotations

# from fastapi import FastAPI
# from fastapi.middleware.cors import CORSMiddleware

# from backend.app.api.routes import router as system_router
# from backend.app.core.config import settings
# from backend.app.core.errors import register_exception_handlers
# from backend.app.core.lifespan import lifespan
# from backend.app.domains.announcements.router import router as announcements_router
# from backend.app.domains.auth.router import router as auth_router
# from backend.app.domains.communities.router import router as communities_router
# from backend.app.domains.finance.router import router as finance_router
# from backend.app.domains.games.router import router as games_router
# from backend.app.domains.participants.router import router as participants_router
# from backend.app.domains.players.router import router as players_router
# from backend.app.domains.venues.router import router as venues_router


# def build_app() -> FastAPI:
#     app = FastAPI(title="SquadGameSignups API", version="0.1.0", lifespan=lifespan)
#     app.add_middleware(
#         CORSMiddleware,
#         allow_origins=settings.cors_origins,
#         allow_credentials=True,
#         allow_methods=["*"],
#         allow_headers=["*"],
#     )
#     register_exception_handlers(app)
#     for r in (
#         system_router,
#         auth_router,
#         communities_router,
#         games_router,
#         finance_router,
#         announcements_router,
#         venues_router,
#         participants_router,
#         players_router,
#     ):
#         app.include_router(r)
#     return app


# ===================================================================


from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from dataclasses import dataclass, field

from aiogram import Bot, Dispatcher, F, Router
from aiogram.types import InputMediaPhoto, Message
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.app.api.routes import router as system_router
from backend.app.core.config import settings
from backend.app.core.errors import register_exception_handlers
from backend.app.core.lifespan import lifespan
from backend.app.domains.announcements.router import router as announcements_router
from backend.app.domains.auth.router import router as auth_router
from backend.app.domains.communities.router import router as communities_router
from backend.app.domains.finance.router import router as finance_router
from backend.app.domains.games.router import router as games_router
from backend.app.domains.participants.router import router as participants_router
from backend.app.domains.players.router import router as players_router
from backend.app.domains.venues.router import router as venues_router

logger = logging.getLogger("squad.bot.slideshow")
GROUP_DEBOUNCE_SECONDS = 0.8


@dataclass
class _MediaBatch:
    file_ids: list[str] = field(default_factory=list)
    trigger_msg_id: int = 0
    flush_task: asyncio.Task[None] | None = None


def build_slideshow_router() -> Router:
    router = Router(name="slideshow_batch")
    batches: dict[tuple[int, str], _MediaBatch] = defaultdict(_MediaBatch)
    locks: dict[tuple[int, str], asyncio.Lock] = defaultdict(asyncio.Lock)

    async def _publish_batch(
        bot: Bot,
        chat_id: int,
        trigger_msg_id: int,
        file_ids: list[str],
    ) -> None:
        if not file_ids:
            return

        logger.info(
            "SLIDESHOW_START | trigger_msg_id=%s chat_id=%s count=%d files=%s",
            trigger_msg_id,
            chat_id,
            len(file_ids),
            file_ids,
        )

        # 1. Нативный Rich Message со слайд-шоу через блоки
        try:
            from aiogram.methods import SendRichMessage
            from aiogram.types import (
                InputRichBlockPhoto,
                InputRichBlockSlideshow,
                InputRichMessage,
            )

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
            logger.warning(
                "SLIDESHOW_RICH_BLOCKS_ERR | chat_id=%s reason=%r",
                chat_id,
                exc_blocks,
            )

        # 2. Rich HTML со слайд-шоу (<tg-slideshow>)
        try:
            from aiogram.methods import SendRichMessage
            from aiogram.types import (
                InputMediaPhoto as RichInputMediaPhoto,
                InputRichMessage,
                InputRichMessageMedia,
            )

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
            logger.warning(
                "SLIDESHOW_RICH_HTML_ERR | chat_id=%s reason=%r",
                chat_id,
                exc_html,
            )

        # 3. Fallback: пачка фото через sendMediaGroup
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
            batch.flush_task = asyncio.create_task(
                _flush_after_debounce(message.bot, group_key)
            )

    return router


def attach_slideshow_router(dp: Dispatcher | None) -> None:
    if dp is None:
        return
    if any(r.name == "slideshow_batch" for r in dp.sub_routers):
        return
    dp.include_router(build_slideshow_router())


def build_app() -> FastAPI:
    app = FastAPI(title="SquadGameSignups API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)
    for r in (
        system_router,
        auth_router,
        communities_router,
        games_router,
        finance_router,
        announcements_router,
        venues_router,
        participants_router,
        players_router,
    ):
        app.include_router(r)

    attach_slideshow_router(getattr(getattr(app, "state", None), "dp", None))
    return app