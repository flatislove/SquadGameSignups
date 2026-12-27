from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import logging
import os
from typing import Any
from urllib.parse import urlencode

from aiogram import Bot, F, Router
from aiogram.exceptions import TelegramAPIError
from aiogram.filters import CommandObject, CommandStart
from aiogram.types import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    InputMediaPhoto,
    Message,
    WebAppInfo,
)

from backend.app.bot.chat_member import is_chat_member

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


def _normalize_group_key(
    chat_id: int,
    media_group_id: str | None,
    message_id: int,
) -> tuple[int, str]:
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


def _webapp_base_url() -> str:
    for env_key in ("WEBAPP_URL", "MINI_APP_URL", "FRONTEND_URL", "APP_URL"):
        raw = (os.getenv(env_key) or "").strip().rstrip("/")
        if raw.startswith("https://"):
            return raw
    return ""


def _build_signup_webapp_url(
    chat_id: int | None,
    game_id: str | None,
    tg_user_id: int,
) -> str | None:
    base = _webapp_base_url()
    if not base:
        return None
    params: dict[str, str] = {"tg_user_id": str(tg_user_id)}
    if chat_id is not None:
        params["chat_id"] = str(chat_id)
    if game_id:
        params["game_id"] = game_id
    return f"{base}?{urlencode(params)}"


def _parse_start_payload(raw_args: str | None) -> tuple[int | None, str | None]:
    """
    Поддерживает форматы deep-link:
    - game_<game_id>
    - signup_<chat_id>_<game_id>
    - <chat_id>:<game_id>
    """
    cleaned = (raw_args or "").strip()
    if not cleaned:
        return None, None

    if ":" in cleaned:
        left, right = cleaned.split(":", 1)
        try:
            return int(left.strip()), right.strip() or None
        except ValueError:
            return None, cleaned

    if cleaned.startswith("signup_"):
        rest = cleaned[len("signup_") :]
        parts = rest.split("_", 1)
        try:
            chat_id = int(parts[0])
            game_id = parts[1].strip() if len(parts) > 1 and parts[1].strip() else None
            return chat_id, game_id
        except ValueError:
            return None, None

    if cleaned.startswith("game_"):
        game_id = cleaned[len("game_") :].strip()
        return None, game_id or None

    return None, None


def _chunk_entries(
    entries: list[_MediaEntry],
    chunk_size: int = MAX_MEDIA_GROUP_ITEMS,
) -> list[list[_MediaEntry]]:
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
            if batch is None or not batch.entries:
                _locks.pop(key, None)
                return
            entries = list(batch.entries)

        chat_id, _ = key
        await _publish_photo_batch(bot, chat_id, entries)
    except asyncio.CancelledError:
        return
    except Exception as exc:
        logger.error(
            "Unexpected error flushing photo batch for key=%s: %s",
            key,
            exc,
            exc_info=True,
        )
    finally:
        current_batch = _batches.get(key)
        if current_batch is None or (
            current_batch.flush_task is not None and current_batch.flush_task.done()
        ):
            _locks.pop(key, None)


@router.message(CommandStart())
async def on_start(message: Message, command: CommandObject | None = None) -> None:
    user = message.from_user
    tg_user_id = int(user.id) if user else None
    payload_args = command.args if command else None

    logger.info(
        "BOT_START | msg_id=%s chat_id=%s user_id=%s args=%r",
        message.message_id,
        message.chat.id,
        tg_user_id,
        payload_args,
    )

    if tg_user_id is None or message.bot is None:
        await message.answer("🫡")
        return

    target_chat_id, game_id = _parse_start_payload(payload_args)
    if target_chat_id is not None:
        allowed = await is_chat_member(message.bot, target_chat_id, tg_user_id)
        if not allowed:
            await message.answer(
                "Доступ к записи открыт только участникам соответствующей группы."
            )
            return

        webapp_url = _build_signup_webapp_url(target_chat_id, game_id, tg_user_id)
        if webapp_url:
            keyboard = InlineKeyboardMarkup(
                inline_keyboard=[
                    [
                        InlineKeyboardButton(
                            text="Открыть запись",
                            web_app=WebAppInfo(url=webapp_url),
                        )
                    ]
                ]
            )
            await message.answer("Нажмите кнопку ниже для записи:", reply_markup=keyboard)
            return

    await message.answer("🫡")


@router.message(F.photo)
async def on_photo(message: Message) -> None:
    if not message.photo or message.bot is None:
        return

    chat_id = int(message.chat.id)
    best_photo = message.photo[-1]
    clean_file_id = (best_photo.file_id or "").strip()
    if not clean_file_id:
        return

    group_key = _normalize_group_key(
        chat_id,
        message.media_group_id,
        int(message.message_id),
    )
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
        if (
            current_task is not None
            and not current_task.done()
            and current_task is not asyncio.current_task()
        ):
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
