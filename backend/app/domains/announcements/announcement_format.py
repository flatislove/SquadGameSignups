from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation
import html
import os
from typing import Any
from urllib.parse import quote, urlparse

from backend.app.core.config import get_settings
from backend.app.core.time import utc_now
from backend.app.domains.games.models import Game


def resolve_game_window(
    payload: Any,
    default_start_time: time | None = None,
    default_end_time: time | None = None,
) -> tuple[date, time, time]:
    raw_date = getattr(payload, "game_date", None)
    raw_start = getattr(payload, "start_time", None)
    raw_end = getattr(payload, "end_time", None)

    game_date = raw_date or utc_now().date()
    start_time = raw_start or default_start_time or time(19, 0)
    end_time = raw_end or default_end_time

    if end_time is None or end_time <= start_time:
        start_dt = datetime.combine(game_date, start_time)
        end_dt = start_dt + timedelta(hours=2)
        end_time = time(23, 59, 59) if end_dt.date() != game_date else end_dt.time()

    return game_date, start_time, end_time


def parse_optional_decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return value if value.is_finite() else None
    try:
        parsed = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        return None
    return parsed if parsed.is_finite() else None


def _format_decimal_plain(value: Decimal) -> str:
    normalized = value.normalize()
    text = format(normalized, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def to_utc_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc)
    return dt.replace(tzinfo=timezone.utc)


def is_due_now(publish_at: datetime | None, now_dt: datetime) -> bool:
    aware_target = to_utc_aware(publish_at)
    if aware_target is None:
        return False
    aware_now = to_utc_aware(now_dt) or now_dt
    return aware_target <= aware_now


def extract_description(payload: Any) -> str:
    desc = getattr(payload, "description", None)
    if isinstance(desc, str) and desc.strip():
        return desc.strip()
    body = getattr(payload, "body", None)
    if isinstance(body, str) and body.strip():
        return body.strip()
    return ""


def safe_http_url(url: str | None) -> str | None:
    cleaned = (url or "").strip()
    if not cleaned:
        return None
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() in {"http", "https"} and parsed.netloc:
        return cleaned
    return None


def resolve_signup_url(game: Game) -> str | None:
    settings = None
    try:
        settings = get_settings()
    except Exception:
        settings = None

    bot_username = (
        getattr(settings, "bot_username", None)
        or os.getenv("BOT_USERNAME")
        or ""
    ).strip().lstrip("@")

    game_id = getattr(game, "id", None)
    if not bot_username or not game_id:
        return None

    start_param = quote(f"signup_{str(game_id).strip()}", safe="-_")
    return f"https://t.me/{bot_username}?startapp={start_param}"


def build_signup_keyboard(game: Game) -> Any:
    button_text = "Записаться"
    signup_url = resolve_signup_url(game)
    raw_id = str(getattr(game, "id", "") or "").strip()
    fallback_callback = f"signup:{raw_id or 'unknown'}"[:64]

    try:
        from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup

        button_payload: dict[str, Any] = {
            "text": button_text,
            "style": "success",
        }
        if signup_url:
            button_payload["url"] = signup_url
        else:
            button_payload["callback_data"] = fallback_callback

        try:
            button = InlineKeyboardButton.model_validate(button_payload)
        except Exception:
            button_payload.pop("style", None)
            button = InlineKeyboardButton.model_validate(button_payload)

        return InlineKeyboardMarkup(inline_keyboard=[[button]])
    except Exception:
        fallback_button: dict[str, Any] = {
            "text": button_text,
            "style": "success",
        }
        if signup_url:
            fallback_button["url"] = signup_url
        else:
            fallback_button["callback_data"] = fallback_callback
        return {"inline_keyboard": [[fallback_button]]}


def build_announcement_text(
    *,
    title: str | None = None,
    game: Game,
    player_limit: int | None = None,
    signups_count: int = 0,
    confirmed_count: int | None = None,
    reserve_count: int | None = None,
    entry_fee: Decimal | None = None,
    organizer_name: str | None = None,
    payment_details: str | None = None,
    venue_name: str | None = None,
    venue_map_link: str | None = None,
    body: str | None = None,
) -> str:
    lines: list[str] = []

    clean_title = (title or "").strip()
    if clean_title:
        lines.append(f"<b>{html.escape(clean_title)}</b>")

    if game.game_date is not None:
        lines.append(f"📅 Дата: {game.game_date.isoformat()}")
    if game.start_time is not None and game.end_time is not None:
        lines.append(
            f"🕒 Время: {game.start_time.strftime('%H:%M')}–{game.end_time.strftime('%H:%M')}"
        )
    elif game.start_time is not None:
        lines.append(f"🕒 Начало: {game.start_time.strftime('%H:%M')}")

    if venue_name:
        safe_venue = html.escape(venue_name.strip())
        safe_link = safe_http_url(venue_map_link)
        if safe_link:
            lines.append(
                f'📍 Площадка: <a href="{html.escape(safe_link, quote=True)}">{safe_venue}</a>'
            )
        else:
            lines.append(f"📍 Площадка: {safe_venue}")

    if entry_fee is not None:
        lines.append(f"💰 Стоимость: {_format_decimal_plain(entry_fee)}")

    clean_organizer = (organizer_name or "").strip()
    if clean_organizer:
        lines.append(f"👤 Организатор: {html.escape(clean_organizer)}")

    clean_payment_details = (payment_details or "").strip()
    if clean_payment_details:
        lines.append(f"💳 Реквизиты: {html.escape(clean_payment_details)}")

    active_signups = max(0, int(signups_count))
    if player_limit is not None and int(player_limit) > 0:
        limit = int(player_limit)
        resolved_confirmed = (
            max(0, int(confirmed_count))
            if confirmed_count is not None
            else min(active_signups, limit)
        )
        resolved_reserve = (
            max(0, int(reserve_count))
            if reserve_count is not None
            else max(0, active_signups - limit)
        )
        lines.append(f"👥 Слотов: {resolved_confirmed}/{limit}")
        if resolved_reserve > 0:
            lines.append(f"⏳ Резерв: {resolved_reserve}")
    elif active_signups > 0:
        lines.append(f"👥 Записалось: {active_signups}")

    custom_body = (body or "").strip()
    if custom_body:
        if lines:
            lines.append("")
        lines.append(html.escape(custom_body))

    return "\n".join(lines)
