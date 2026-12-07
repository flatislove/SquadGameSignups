# from __future__ import annotations

# import logging

# from aiogram import F, Router
# from aiogram.filters import CommandStart
# from aiogram.types import Message

# logger = logging.getLogger("squad.bot.router")

# router = Router(name="squad_bot")


# @router.message(CommandStart())
# async def on_start(message: Message) -> None:
#     logger.info(
#         "BOT_START | msg_id=%s chat_id=%s user_id=%s",
#         message.message_id,
#         message.chat.id,
#         message.from_user.id if message.from_user else None,
#     )
#     await message.answer("Бот активен. Используйте меню или команды для работы с записями.")


# @router.message(F.text)
# async def on_text_fallback(message: Message) -> None:
#     logger.debug(
#         "BOT_TEXT | msg_id=%s chat_id=%s text=%r",
#         message.message_id,
#         message.chat.id,
#         message.text,
#     )

# ==================================


from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from dataclasses import dataclass, field

from aiogram import Bot, F, Router
from aiogram.filters import CommandStart
from aiogram.methods import SendRichMessage
from aiogram.types import (
    InputMediaPhoto,
    InputRichBlockPhoto,
    InputRichBlockSlideshow,
    InputRichMessage,
    InputRichMessageMedia,
    Message,
)

logger = logging.getLogger("squad.bot.router")

GROUP_DEBOUNCE_SECONDS = 0.8


@dataclass
class _MediaBatch:
    file_ids: list[str] = field(default_factory=list)
    trigger_msg_id: int = 0
    flush_task: asyncio.Task[None] | None = None


_batches: dict[tuple[int, str], _MediaBatch] = defaultdict(_MediaBatch)
_locks: dict[tuple[int, str], asyncio.Lock] = defaultdict(asyncio.Lock)

router = Router(name="squad_bot")


async def _publish_slideshow_batch(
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

    # 2. Rich HTML со слайд-шоу и media-элементами tg://photo?id=...
    try:
        media_items = [
            InputRichMessageMedia(
                id=f"slide_{idx}",
                media=InputMediaPhoto(media=fid),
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

    # 3. Fallback: отправляем все фото пачкой через sendMediaGroup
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
        async with _locks[key]:
            batch = _batches.pop(key, None)
            if batch is None or not batch.file_ids:
                return
            file_ids = batch.file_ids
            trigger_msg_id = batch.trigger_msg_id

        chat_id, _ = key
        await _publish_slideshow_batch(bot, chat_id, trigger_msg_id, file_ids)
    except asyncio.CancelledError:
        return


@router.message(CommandStart())
async def on_start(message: Message) -> None:
    logger.info(
        "BOT_START | msg_id=%s chat_id=%s user_id=%s",
        message.message_id,
        message.chat.id,
        message.from_user.id if message.from_user else None,
    )
    await message.answer("Бот активен. Используйте меню или команды для работы с записями.")


@router.message(F.photo)
async def on_photo(message: Message) -> None:
    if not message.photo or message.bot is None:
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

    async with _locks[group_key]:
        batch = _batches[group_key]
        if not batch.file_ids:
            batch.trigger_msg_id = message.message_id
        batch.file_ids.append(best_photo.file_id)

        if batch.flush_task and not batch.flush_task.done():
            batch.flush_task.cancel()
        batch.flush_task = asyncio.create_task(
            _flush_after_debounce(message.bot, group_key)
        )


@router.message(F.text)
async def on_text_fallback(message: Message) -> None:
    logger.debug(
        "BOT_TEXT | msg_id=%s chat_id=%s text=%r",
        message.message_id,
        message.chat.id,
        message.text,
    )