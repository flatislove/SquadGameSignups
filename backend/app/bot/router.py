from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import logging
from typing import Any

from aiogram import Bot, F, Router
from aiogram.exceptions import TelegramAPIError
from aiogram.filters import CommandStart
from aiogram.types import InputMediaPhoto, Message

logger = logging.getLogger("squad.bot.router")

GROUP_DEBOUNCE_SECONDS = 0.8
MAX_MEDIA_GROUP_ITEMS = 10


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


def _normalize_group_key(chat_id: int, media_group_id: str | None, message_id: int) -> tuple[int, str]:
    cleaned_group = (media_group_id or "").strip()
    if cleaned_group:
        return (int(chat_id), cleaned_group)
    return (int(chat_id), f"single:{int(message_id)}")


def _get_lock(key: tuple[int, str]) -> asyncio.Lock:
    lock = _locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _locks[key] = lock
    return lock


def _chunk_entries(entries: list[_MediaEntry], chunk_size: int = MAX_MEDIA_GROUP_ITEMS) -> list[list[_MediaEntry]]:
    size = max(1, int(chunk_size))
    return [entries[idx : idx + size] for idx in range(0, len(entries), size)]


async def _publish_photo_chunk(
    bot: Bot,
    chat_id: int,
    entries: list[_MediaEntry],
) -> None:
    if not entries:
        return

    ordered = sorted(entries, key=lambda item: item.message_id)
    file_ids = [item.file_id for item in ordered if item.file_id and item.file_id.strip()]
    if not file_ids:
        return

    logger.info(
        "PHOTO_BATCH_SEND | chat_id=%s count=%d msg_ids=%s",
        chat_id,
        len(file_ids),
        [item.message_id for item in ordered],
    )

    try:
        if len(file_ids) == 1:
            sent = await bot.send_photo(chat_id=chat_id, photo=file_ids[0])
            logger.info(
                "PHOTO_SINGLE_OK | chat_id=%s sent_msg_id=%s",
                chat_id,
                sent.message_id,
            )
            return

        media_group = [InputMediaPhoto(media=fid) for fid in file_ids]
        sent_msgs = await bot.send_media_group(chat_id=chat_id, media=media_group)
        logger.info(
            "PHOTO_GROUP_OK | chat_id=%s count=%d msg_ids=%s",
            chat_id,
            len(sent_msgs),
            [m.message_id for m in sent_msgs],
        )
    except TelegramAPIError as exc:
        logger.error(
            "PHOTO_BATCH_FAILED | chat_id=%s count=%d error=%s",
            chat_id,
            len(file_ids),
            exc,
            exc_info=True,
        )
        raise


async def _publish_photo_batch(
    bot: Bot,
    chat_id: int,
    entries: list[_MediaEntry],
) -> None:
    if not entries:
        return

    ordered = sorted(entries, key=lambda item: item.message_id)
    for chunk in _chunk_entries(ordered, MAX_MEDIA_GROUP_ITEMS):
        await _publish_photo_chunk(bot, chat_id, chunk)


async def _flush_after_debounce(bot: Bot, key: tuple[int, str]) -> None:
    try:
        await asyncio.sleep(GROUP_DEBOUNCE_SECONDS)
        lock = _get_lock(key)
        async with lock:
            batch = _batches.pop(key, None)
            _locks.pop(key, None)
            if batch is None or not batch.entries:
                return
            entries = list(batch.entries)

        chat_id, _ = key
        await _publish_photo_batch(bot, chat_id, entries)
    except asyncio.CancelledError:
        return
    except Exception as exc:
        logger.error("Unexpected error flushing photo batch for key=%s: %s", key, exc, exc_info=True)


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

    chat_id = int(message.chat.id)
    best_photo = message.photo[-1]
    clean_file_id = (best_photo.file_id or "").strip()
    if not clean_file_id:
        return

    group_key = _normalize_group_key(chat_id, message.media_group_id, int(message.message_id))
    lock = _get_lock(group_key)

    logger.info(
        "INCOMING_PHOTO | msg_id=%s chat_id=%s media_group_id=%s file_id=%s",
        message.message_id,
        chat_id,
        message.media_group_id,
        clean_file_id,
    )

    async with lock:
        batch = _batches.get(group_key)
        if batch is None:
            batch = _MediaBatch()
            _batches[group_key] = batch

        batch.entries.append(
            _MediaEntry(message_id=int(message.message_id), file_id=clean_file_id)
        )

        current_task = batch.flush_task
        if current_task is not None and not current_task.done() and current_task is not asyncio.current_task():
            current_task.cancel()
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
