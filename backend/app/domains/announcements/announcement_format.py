from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation
import html
import os
from typing import Any
from urllib.parse import urlencode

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
    if value is None:
        return None
    if isinstance(value, Decimal):
        return value if value.is_finite() else None
    try:
        parsed = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        return None
    return parsed if parsed.is_finite() else None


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
    if cleaned.startswith(("https://", "http://")):
        return cleaned
    return None


def resolve_mini_app_signup_url(game: Game) -> str | None:
    settings = None
    try:
        settings = get_settings()
    except Exception:
        settings = None

    raw_app_url = (
        getattr(settings, "webapp_url", None)
        or getattr(settings, "mini_app_url", None)
        or getattr(settings, "frontend_url", None)
        or os.getenv("WEBAPP_URL")
        or os.getenv("MINI_APP_URL")
        or os.getenv("FRONTEND_URL")
        or ""
    ).strip()

    safe_app_url = safe_http_url(raw_app_url)
    if safe_app_url:
        sep = "&" if "?" in safe_app_url else "?"
        query = urlencode({
            "gameId": str(game.id),
            "communityId": str(game.community_id),
            "tab": "signup",
        })
        return f"{safe_app_url}{sep}{query}"

    bot_username = (
        getattr(settings, "bot_username", None)
        or os.getenv("BOT_USERNAME")
        or ""
    ).strip().lstrip("@")
    app_short_name = (
        getattr(settings, "webapp_short_name", None)
        or os.getenv("WEBAPP_SHORT_NAME")
        or "app"
    ).strip("/")
    if bot_username:
        return f"https://t.me/{bot_username}/{app_short_name}?startapp=signup_{game.id}"

    return None


def build_signup_keyboard(game: Game) -> Any:
    button_text = "Записаться"
    signup_url = resolve_mini_app_signup_url(game)

    try:
        from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

        if signup_url and signup_url.startswith("https://") and "/games/" not in signup_url:
            btn_kwargs: dict[str, Any] = {
                "text": button_text,
                "web_app": WebAppInfo(url=signup_url),
                "style": "success",
            }
        elif signup_url and signup_url.startswith(("https://", "http://")):
            btn_kwargs = {
                "text": button_text,
                "url": signup_url,
                "style": "success",
            }
        else:
            btn_kwargs = {
                "text": button_text,
                "callback_data": f"signup:{game.id}",
                "style": "success",
            }

        try:
            button = InlineKeyboardButton(**btn_kwargs)
        except TypeError:
            btn_kwargs.pop("style", None)
            button = InlineKeyboardButton(**btn_kwargs)

        return InlineKeyboardMarkup(inline_keyboard=[[button]])
    except Exception:
        btn_dict: dict[str, Any] = {"text": button_text, "style": "success"}
        if signup_url:
            btn_dict["url"] = signup_url
        else:
            btn_dict["callback_data"] = f"signup:{game.id}"
        return {"inline_keyboard": [[btn_dict]]}


def build_announcement_text(
    *,
    title: str | None,
    game: Game,
    player_limit: int | None = None,
    signups_count: int = 0,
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

    details: list[str] = []
    if game.game_date is not None:
        details.append(f"📅 Дата: {game.game_date.isoformat()}")
    if game.start_time is not None and game.end_time is not None:
        details.append(
            f"🕒 Время: {game.start_time.strftime('%H:%M')}–{game.end_time.strftime('%H:%M')}"
        )
    elif game.start_time is not None:
        details.append(f"🕒 Начало: {game.start_time.strftime('%H:%M')}")

    if venue_name:
        safe_venue = html.escape(venue_name.strip())
        safe_link = safe_http_url(venue_map_link)
        if safe_link:
            details.append(
                f'📍 Площадка: <a href="{html.escape(safe_link, quote=True)}">{safe_venue}</a>'
            )
        else:
            details.append(f"📍 Площадка: {safe_venue}")

    if entry_fee is not None:
        details.append(f"💰 Стоимость: {entry_fee:g}")

    clean_organizer = (organizer_name or "").strip()
    if clean_organizer:
        details.append(f"👤 Организатор: {html.escape(clean_organizer)}")

    clean_payment_details = (payment_details or "").strip()
    if clean_payment_details:
        details.append(f"💳 Реквизиты: {html.escape(clean_payment_details)}")

    active_signups = max(0, int(signups_count))
    if player_limit is not None and int(player_limit) > 0:
        limit = int(player_limit)
        details.append(f"👥 Слотов: {active_signups}/{limit}")
        reserve_count = max(0, active_signups - limit)
        if reserve_count > 0:
            details.append(f"⏳ Резерв: {reserve_count}")
    elif active_signups > 0:
        details.append(f"👥 Записалось: {active_signups}")

    if details:
        if lines:
            lines.append("")
        lines.extend(details)

    custom_body = (body or "").strip()
    if custom_body:
        lines.append("")
        lines.append(html.escape(custom_body))

    return "\n".join(lines)
