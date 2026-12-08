from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field

from aiogram import Bot, F, Router
from aiogram.filters import CommandStart
from aiogram.types import InputMediaPhoto, Message

logger = logging.getLogger("squad.bot.router")

GROUP_DEBOUNCE_SECONDS = 0.8


@dataclass
class _MediaEntry:
    message_id: int
    file_id: str


@dataclass
class _MediaBatch:
    entries: list[_MediaEntry] = field(default_factory=list)
    flush_task: asyncio.Task[None] | None = None


_batches: dict[tuple[int, str], _MediaBatch] = {}
_locks: dict[tuple[int, str], asyncio.Lock] = {}

router = Router(name="squad_bot")


def _get_lock(key: tuple[int, str]) -> asyncio.Lock:
    lock = _locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _locks[key] = lock
    return lock


async def _publish_photo_batch(
    bot: Bot,
    chat_id: int,
    entries: list[_MediaEntry],
) -> None:
    if not entries:
        return

    ordered = sorted(entries, key=lambda item: item.message_id)
    file_ids = [item.file_id for item in ordered]

    logger.info(
        "PHOTO_BATCH_SEND | chat_id=%s count=%d msg_ids=%s",
        chat_id,
        len(file_ids),
        [item.message_id for item in ordered],
    )

    if len(file_ids) == 1:
        sent = await bot.send_photo(chat_id=chat_id, photo=file_ids[0])
        logger.info(
            "PHOTO_SINGLE_OK | chat_id=%s sent_msg_id=%s",
            chat_id,
            sent.message_id,
        )
        return

    media_group = [
        InputMediaPhoto(media=fid)
        for fid in file_ids
    ]
    sent_msgs = await bot.send_media_group(chat_id=chat_id, media=media_group)
    logger.info(
        "PHOTO_GROUP_OK | chat_id=%s count=%d msg_ids=%s",
        chat_id,
        len(sent_msgs),
        [m.message_id for m in sent_msgs],
    )


async def _flush_after_debounce(bot: Bot, key: tuple[int, str]) -> None:
    try:
        await asyncio.sleep(GROUP_DEBOUNCE_SECONDS)
        lock = _get_lock(key)
        async with lock:
            batch = _batches.pop(key, None)
            _locks.pop(key, None)
            if batch is None or not batch.entries:
                return
            entries = batch.entries

        chat_id, _ = key
        await _publish_photo_batch(bot, chat_id, entries)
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
    lock = _get_lock(group_key)

    logger.info(
        "INCOMING_PHOTO | msg_id=%s chat_id=%s media_group_id=%s file_id=%s",
        message.message_id,
        chat_id,
        message.media_group_id,
        best_photo.file_id,
    )

    async with lock:
        batch = _batches.get(group_key)
        if batch is None:
            batch = _MediaBatch()
            _batches[group_key] = batch

        batch.entries.append(
            _MediaEntry(message_id=message.message_id, file_id=best_photo.file_id)
        )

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