import asyncio
import base64
from datetime import datetime
from html import escape
import json
import logging
from urllib.parse import quote
from telegram import InlineKeyboardButton, InlineKeyboardMarkup
from telegram.error import TelegramError

from backend.core.config import settings
from backend.modules.payments.receipts import process_receipt_payload

logger = logging.getLogger(__name__)

_RU_WEEKDAYS = {
    0: "Понедельник",
    1: "Вторник",
    2: "Среда",
    3: "Четверг",
    4: "Пятница",
    5: "Суббота",
    6: "Воскресенье",
}


def _safe_int(value, default: int = 0) -> int:
    if value is None or isinstance(value, bool):
        return default
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return default


def _resolve_webapp_base_url(base_url: str | None = None) -> str:
    candidate = base_url or getattr(settings, "WEBAPP_BASE_URL", "")
    return str(candidate).strip().rstrip("/")


def _resolve_bot_username(bot_username: str | None = None) -> str:
    candidate = (
        bot_username
        or getattr(settings, "clean_bot_username", "")
        or getattr(settings, "BOT_USERNAME", "")
    )
    return str(candidate).strip().lstrip("@")


def _encode_receipt_start_payload(
    chat_id: int | str | None = None,
    message_id: int | str | None = None,
) -> str:
    if chat_id is None and message_id is None:
        return ""

    compact: dict[str, object] = {}
    if chat_id is not None:
        compact["c"] = str(chat_id)
    if message_id is not None:
        try:
            compact["m"] = int(message_id)
        except (TypeError, ValueError):
            pass

    if not compact:
        return ""

    raw_json = json.dumps(compact, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw_json).decode("ascii").rstrip("=")


def _format_hm(raw_time: str) -> str:
    val = str(raw_time or "").strip()
    if not val:
        return ""
    parts = val.split(":")
    if len(parts) >= 2:
        return f"{parts[0].zfill(2)}:{parts[1].zfill(2)}"
    return val


def _format_date_with_weekday(raw_date: str) -> str:
    date_str = str(raw_date or "").strip()
    if not date_str:
        return "Уточняется"
    try:
        dt = datetime.strptime(date_str[:10], "%Y-%m-%d")
        weekday_ru = _RU_WEEKDAYS.get(dt.weekday())
        if weekday_ru:
            return f"{date_str}, {weekday_ru}"
    except ValueError:
        pass
    return date_str


def _format_price(raw_price) -> str:
    if raw_price is None or raw_price == "":
        return "Бесплатно"
    try:
        num = float(str(raw_price).replace(",", ".").strip())
        if num <= 0:
            return "Бесплатно"
        if num.is_integer():
            return f"{int(num)} ₸"
        return f"{num:g} ₸"
    except (ValueError, TypeError):
        cleaned = str(raw_price).strip()
        return cleaned or "Бесплатно"


def _extract_venue_name(game_data: dict) -> str:
    nested_venue = game_data.get("venue") if isinstance(game_data.get("venue"), dict) else {}
    nested_location = game_data.get("location") if isinstance(game_data.get("location"), dict) else {}
    candidates = (
        game_data.get("venue_name"),
        game_data.get("venue_title"),
        nested_venue.get("name"),
        nested_venue.get("title"),
        game_data.get("location_name"),
        nested_location.get("name"),
        game_data.get("loc_name"),
    )
    for val in candidates:
        cleaned = str(val or "").strip()
        if cleaned:
            return cleaned
    return "Уточняется"


def _build_reminders_block(game_data: dict) -> list[str]:
    reminders: list[str] = []

    custom_notes = (
        game_data.get("reminder_text")
        or game_data.get("reminders")
        or game_data.get("rules")
        or game_data.get("notes")
        or ""
    )
    if isinstance(custom_notes, (list, tuple)):
        for item in custom_notes:
            cleaned = str(item or "").strip()
            if cleaned:
                reminders.append(cleaned)
    else:
        for line in str(custom_notes).splitlines():
            cleaned = line.strip()
            if cleaned:
                reminders.append(cleaned)

    payment_details = str(game_data.get("payment_details") or "").strip()
    if payment_details and payment_details not in reminders:
        reminders.append(f"Оплата/реквизиты: {payment_details}")

    if not reminders:
        return []

    block = ["", "<b>Напоминания:</b>"]
    for item in reminders:
        block.append(f"• {escape(item)}")
    return block


def build_announcement_text(
    game_data: dict,
    main_count: int = 0,
    max_players: int | None = None,
    reserve_count: int = 0,
) -> str:
    date_label = _format_date_with_weekday(str(game_data.get("date") or ""))
    raw_start = (
        game_data.get("start_time")
        if game_data.get("start_time") is not None
        else game_data.get("time_start")
    )
    raw_end = (
        game_data.get("end_time")
        if game_data.get("end_time") is not None
        else game_data.get("time_end")
    )
    start_time = _format_hm(str(raw_start or ""))
    end_time = _format_hm(str(raw_end or ""))

    if start_time and end_time:
        time_label = f"{start_time} - {end_time}"
    elif start_time:
        time_label = start_time
    else:
        time_label = ""

    date_line = f"📅 {escape(date_label)}"

    venue_name = escape(_extract_venue_name(game_data))
    nested_venue = game_data.get("venue") if isinstance(game_data.get("venue"), dict) else {}
    map_link = str(
        game_data.get("map_link")
        or nested_venue.get("map_link")
        or game_data.get("loc_link")
        or ""
    ).strip()
    if map_link.startswith(("http://", "https://")):
        location_line = f'📍 <a href="{escape(map_link, quote=True)}">{venue_name}</a>'
    else:
        location_line = f"📍 {venue_name}"

    raw_price = (
        game_data.get("price")
        if game_data.get("price") is not None
        else game_data.get("cost")
    )
    price_label = escape(_format_price(raw_price))

    raw_organizer = (
        game_data.get("organizer_name")
        if game_data.get("organizer_name") is not None
        else game_data.get("org_name")
    )
    organizer_name = str(raw_organizer or "").strip()

    raw_limit = (
        max_players
        if max_players is not None
        else (
            game_data.get("player_limit")
            if game_data.get("player_limit") is not None
            else game_data.get("max_players")
        )
    )
    limit = _safe_int(raw_limit, default=0)
    roster_line = escape(f"{_safe_int(main_count)}/{limit} Список; {_safe_int(reserve_count)} резерв")

    lines = [
        "🏐 Volleyball",
        "",
        date_line,
    ]
    if time_label:
        lines.append(f"🕒 {escape(time_label)}")
    lines.extend([
        location_line,
        f"💰 {price_label}",
    ])
    if organizer_name:
        lines.append(f"👤 {escape(organizer_name)}")
    lines.extend([
        "",
        roster_line,
    ])
    lines.extend(_build_reminders_block(game_data))
    return "\n".join(lines)


def build_payment_reminder_text(
    game_data: dict,
    unpaid_mentions: list[str] | None = None,
) -> str:
    date_label = _format_date_with_weekday(str(game_data.get("date") or ""))
    start_time = _format_hm(str(game_data.get("start_time") or game_data.get("time_start") or ""))
    end_time = _format_hm(str(game_data.get("end_time") or game_data.get("time_end") or ""))
    time_label = f"{start_time} - {end_time}" if start_time and end_time else start_time
    price_label = _format_price(
        game_data.get("price") if game_data.get("price") is not None else game_data.get("cost")
    )
    payment_details = str(game_data.get("payment_details") or "").strip()

    lines = [
        "💳 <b>Напоминание об оплате</b>",
        "",
        f"📅 {escape(date_label)}" + (f" ({escape(time_label)})" if time_label else ""),
        f"💰 Сумма: {escape(price_label)}",
    ]
    if payment_details:
        lines.append(f"🏦 Реквизиты: {escape(payment_details)}")

    clean_mentions = [str(m).strip() for m in (unpaid_mentions or []) if str(m).strip()]
    if clean_mentions:
        lines.append("")
        lines.append("Не отмечена оплата: " + ", ".join(escape(m) for m in clean_mentions))

    return "\n".join(lines)


def build_signup_page_url(
    game_id: str,
    base_url: str | None = None,
) -> str:
    clean_base = _resolve_webapp_base_url(base_url)
    clean_game_id = quote(str(game_id or "").strip(), safe="")
    return f"{clean_base}/signup.html?game_id={clean_game_id}"


def build_signup_deep_link(game_id: str, bot_username: str | None = None) -> str:
    clean_username = _resolve_bot_username(bot_username)
    clean_game_id = str(game_id or "").strip()
    return f"https://t.me/{clean_username}?startapp=game_{clean_game_id}"


def build_deposit_topup_url(
    receipt_id: str,
    base_url: str | None = None,
    bot_username: str | None = None,
    chat_id: int | str | None = None,
    message_id: int | str | None = None,
) -> str | None:
    clean_receipt_id = str(receipt_id or "").strip()
    if not clean_receipt_id:
        return None
    clean_username = _resolve_bot_username(bot_username)
    if not clean_username:
        logger.warning("Cannot build deposit deep link: BOT_USERNAME is empty.")
        return None

    max_startapp_len = int(getattr(settings, "MAX_STARTAPP_LEN", 480) or 480)
    base_param = f"deposit_{clean_receipt_id}"
    encoded_payload = _encode_receipt_start_payload(
        chat_id=chat_id,
        message_id=message_id,
    )
    if encoded_payload:
        candidate_param = f"{base_param}__{encoded_payload}"
        if len(candidate_param) <= max_startapp_len:
            return f"https://t.me/{clean_username}?startapp={quote(candidate_param, safe='_-')}"

    return f"https://t.me/{clean_username}?startapp={quote(base_param, safe='_-')}"


def build_receipt_page_url(
    receipt_id: str,
    base_url: str | None = None,
    bot_username: str | None = None,
    evaluation=None,
    chat_id: int | str | None = None,
    message_id: int | str | None = None,
) -> str | None:
    clean_receipt_id = str(receipt_id or "").strip()
    if not clean_receipt_id:
        return None
    clean_username = _resolve_bot_username(bot_username)
    if not clean_username:
        logger.warning("Cannot build receipt deep link: BOT_USERNAME is empty.")
        return None

    max_startapp_len = int(getattr(settings, "MAX_STARTAPP_LEN", 480) or 480)
    base_param = f"receipt_{clean_receipt_id}"
    encoded_payload = _encode_receipt_start_payload(
        chat_id=chat_id,
        message_id=message_id,
    )
    if encoded_payload:
        candidate_param = f"{base_param}__{encoded_payload}"
        if len(candidate_param) <= max_startapp_len:
            return f"https://t.me/{clean_username}?startapp={quote(candidate_param, safe='_-')}"

    return f"https://t.me/{clean_username}?startapp={quote(base_param, safe='_-')}"


def _build_signup_button(signup_url: str) -> InlineKeyboardButton:
    try:
        return InlineKeyboardButton(
            text="Запись",
            url=signup_url,
            api_kwargs={"style": "success"},
        )
    except TypeError:
        return InlineKeyboardButton(
            text="Запись",
            url=signup_url,
        )


def _format_parsed_field_value(val) -> str:
    if val is None or val == "":
        return "—"
    if isinstance(val, datetime):
        return val.strftime("%d.%m.%Y %H:%M")
    return str(val)


def build_receipt_message_text(
    tag: str,
    evaluation=None,
    parsed=None,
    paid_player_name: str | None = None,
    paid_amount: int | None = None,
) -> str:
    summary_text = tag
    if evaluation is not None:
        summary_text = getattr(evaluation, "summary_message", None) or tag

    lines = [f"<b>{escape(str(summary_text or ''))}</b>"]

    if parsed is not None:
        amount_raw = getattr(parsed, "amount", None)
        currency = getattr(parsed, "currency", None) or "KZT"
        amount_str = (
            f"{escape(_format_parsed_field_value(amount_raw))} {escape(str(currency))}"
            if amount_raw is not None
            else "—"
        )
        lines.extend([
            "",
            "<b>Распознанные поля:</b>",
            f"• Сумма: {amount_str}",
            f"• Номер чека: {escape(_format_parsed_field_value(getattr(parsed, 'receipt_number', None)))}",
            f"• Получатель: {escape(_format_parsed_field_value(getattr(parsed, 'recipient', None)))}",
            f"• Дата и время: {escape(_format_parsed_field_value(getattr(parsed, 'paid_at', None)))}",
        ])

    is_valid = bool(getattr(evaluation, "is_valid", False)) if evaluation is not None else False
    errors = list(getattr(evaluation, "errors", None) or []) if evaluation is not None else []
    if not is_valid and errors:
        lines.append("")
        lines.append("<b>Причины отклонения:</b>")
        for err in errors:
            msg = getattr(err, "message", None) if not isinstance(err, dict) else err.get("message")
            lines.append(f"• {escape(str(msg or err))}")

    if paid_player_name:
        amount_suffix = f" ({escape(str(paid_amount))} ₸)" if paid_amount is not None else ""
        lines.append("")
        lines.append(f"✅ Оплата отмечена: <b>{escape(paid_player_name)}</b>{amount_suffix}")

    return "\n".join(lines)


class TelegramGateway:
    def __init__(self, webapp_base_url: str | None = None):
        self._bot = None
        self._webapp_base_url = _resolve_webapp_base_url(webapp_base_url)

    def set_bot(self, bot):
        self._bot = bot

    def build_markup(self, game_id: str, bot_username: str | None = None) -> InlineKeyboardMarkup:
        signup_url = build_signup_deep_link(
            game_id=game_id,
            bot_username=bot_username,
        )
        return InlineKeyboardMarkup([[_build_signup_button(signup_url)]])

    def build_receipt_markup(
        self,
        receipt_id: str,
        button_text: str,
        bot_username: str | None = None,
        evaluation=None,
        chat_id: int | str | None = None,
        message_id: int | str | None = None,
    ) -> InlineKeyboardMarkup | None:
        is_valid = bool(getattr(evaluation, "is_valid", False)) if evaluation is not None else False
        if not is_valid:
            return None

        topup_url = build_deposit_topup_url(
            receipt_id=receipt_id,
            base_url=self._webapp_base_url,
            bot_username=bot_username,
            chat_id=chat_id,
            message_id=message_id,
        )
        if not topup_url:
            return None

        label = str(button_text or "Зачислить депозит").strip() or "Зачислить депозит"
        return InlineKeyboardMarkup([
            [InlineKeyboardButton(text=label, url=topup_url)]
        ])

    async def send_payment_reminder(
        self,
        chat_id: int | str,
        game_id: str,
        game_data: dict,
        unpaid_mentions: list[str] | None = None,
        bot_username: str | None = None,
    ) -> int | None:
        if not self._bot or not chat_id:
            logger.error("TelegramGateway bot instance or chat_id missing for payment reminder.")
            return None

        text = build_payment_reminder_text(
            game_data=game_data,
            unpaid_mentions=unpaid_mentions,
        )
        reply_markup = self.build_markup(game_id=game_id, bot_username=bot_username) if game_id else None

        try:
            msg = await self._bot.send_message(
                chat_id=chat_id,
                text=text,
                reply_markup=reply_markup,
                parse_mode="HTML",
                disable_web_page_preview=True,
            )
            return msg.message_id
        except TelegramError as te:
            logger.warning(f"Telegram error sending payment reminder to chat {chat_id}: {te}")
            return None
        except Exception as e:
            logger.warning(f"Unexpected error sending payment reminder to chat {chat_id}: {e}")
            return None

    async def send_game_announcement(
        self,
        chat_id: int,
        game_id: str,
        game_data: dict,
        bot_username: str | None = None,
        main_count: int = 0,
        reserve_count: int = 0,
    ):
        if not self._bot:
            logger.error("TelegramGateway bot instance not set.")
            return None

        raw_limit = (
            game_data.get("player_limit")
            if game_data.get("player_limit") is not None
            else game_data.get("max_players")
        )
        text = build_announcement_text(
            game_data=game_data,
            main_count=main_count,
            max_players=raw_limit,
            reserve_count=reserve_count,
        )
        reply_markup = self.build_markup(game_id=game_id, bot_username=bot_username)

        try:
            msg = await self._bot.send_message(
                chat_id=chat_id,
                text=text,
                reply_markup=reply_markup,
                parse_mode="HTML",
                disable_web_page_preview=True,
            )
            logger.info(
                f"Successfully sent announcement for game {game_id} to chat {chat_id}, message_id: {msg.message_id}"
            )
            return msg.message_id
        except TelegramError as te:
            logger.error(f"Telegram error sending announcement to chat {chat_id}: {te}")
            return None
        except Exception as e:
            logger.error(f"Unexpected error sending announcement to chat {chat_id}: {e}")
            return None

    async def update_game_announcement(
        self,
        chat_id: int,
        message_id: int,
        game_id: str,
        game_data: dict,
        bot_username: str | None = None,
        main_count: int = 0,
        reserve_count: int = 0,
    ) -> bool:
        if not self._bot or not chat_id or not message_id:
            return False

        raw_limit = (
            game_data.get("player_limit")
            if game_data.get("player_limit") is not None
            else game_data.get("max_players")
        )
        text = build_announcement_text(
            game_data=game_data,
            main_count=main_count,
            max_players=raw_limit,
            reserve_count=reserve_count,
        )
        reply_markup = self.build_markup(game_id=game_id, bot_username=bot_username)

        try:
            await self._bot.edit_message_text(
                chat_id=chat_id,
                message_id=message_id,
                text=text,
                reply_markup=reply_markup,
                parse_mode="HTML",
                disable_web_page_preview=True,
            )
            return True
        except TelegramError as te:
            if "message is not modified" in str(te).lower():
                return True
            logger.warning(
                f"Failed to edit announcement message {message_id} in chat {chat_id}: {te}"
            )
            return False
        except Exception as e:
            logger.warning(
                f"Unexpected error editing announcement message {message_id} in chat {chat_id}: {e}"
            )
            return False

    async def sync_announcement_message(
        self,
        chat_id: int | str,
        message_id: int | str | None,
        game_id: str,
        game_data: dict,
        bot_username: str | None = None,
        main_count: int = 0,
        reserve_count: int = 0,
    ) -> bool:
        clean_chat_id = _safe_int(chat_id, default=0)
        clean_msg_id = _safe_int(message_id, default=0)
        if not clean_chat_id or not clean_msg_id:
            return False
        return await self.update_game_announcement(
            chat_id=clean_chat_id,
            message_id=clean_msg_id,
            game_id=game_id,
            game_data=game_data,
            bot_username=bot_username,
            main_count=main_count,
            reserve_count=reserve_count,
        )

    async def delete_message(
        self,
        chat_id: int | str,
        message_id: int,
    ) -> bool:
        if not self._bot or not chat_id or not message_id:
            return False

        try:
            await self._bot.delete_message(
                chat_id=chat_id,
                message_id=int(message_id),
            )
            return True
        except TelegramError as te:
            logger.warning(
                f"Failed to delete message {message_id} in chat {chat_id}: {te}"
            )
            return False
        except Exception as e:
            logger.warning(
                f"Unexpected error deleting message {message_id} in chat {chat_id}: {e}"
            )
            return False

    async def send_receipt_result(
        self,
        chat_id: int | str,
        raw_text: str | None = None,
        pdf_bytes: bytes | None = None,
        image_bytes: bytes | None = None,
        bot_username: str | None = None,
    ):
        if not self._bot:
            logger.error("TelegramGateway bot instance not set.")
            return None

        result = await asyncio.to_thread(
            process_receipt_payload,
            raw_text=raw_text,
            pdf_bytes=pdf_bytes,
            image_bytes=image_bytes,
            webapp_base_url=self._webapp_base_url,
        )
        parsed = getattr(result, "parsed", None)
        text = build_receipt_message_text(
            tag=result.tag,
            evaluation=result.evaluation,
            parsed=parsed,
        )
        btn_label = "Зачислить депозит" if getattr(result.evaluation, "is_valid", False) else result.button_text
        reply_markup = self.build_receipt_markup(
            result.receipt_id,
            btn_label,
            bot_username=bot_username,
            evaluation=result.evaluation,
            chat_id=chat_id,
        )

        try:
            msg = await self._bot.send_message(
                chat_id=chat_id,
                text=text,
                reply_markup=reply_markup,
                parse_mode="HTML",
                disable_web_page_preview=True,
            )
            if reply_markup and _encode_receipt_start_payload(chat_id=chat_id, message_id=msg.message_id):
                updated_markup = self.build_receipt_markup(
                    result.receipt_id,
                    btn_label,
                    bot_username=bot_username,
                    evaluation=result.evaluation,
                    chat_id=chat_id,
                    message_id=msg.message_id,
                )
                if updated_markup:
                    try:
                        await self._bot.edit_message_reply_markup(
                            chat_id=chat_id,
                            message_id=msg.message_id,
                            reply_markup=updated_markup,
                        )
                    except TelegramError:
                        pass
            return msg.message_id
        except TelegramError as te:
            logger.error(f"Telegram error sending receipt result to chat {chat_id}: {te}")
            return None
        except Exception as e:
            logger.error(f"Unexpected error sending receipt result to chat {chat_id}: {e}")
            return None

    async def mark_receipt_message_paid(
        self,
        chat_id: int | str,
        message_id: int,
        tag: str,
        evaluation,
        player_name: str,
        paid_amount: int | None = None,
        parsed=None,
    ) -> bool:
        if not self._bot or not chat_id or not message_id:
            return False

        updated_text = build_receipt_message_text(
            tag=tag,
            evaluation=evaluation,
            parsed=parsed,
            paid_player_name=player_name,
            paid_amount=paid_amount,
        )

        try:
            await self._bot.edit_message_text(
                chat_id=chat_id,
                message_id=message_id,
                text=updated_text,
                reply_markup=None,
                parse_mode="HTML",
                disable_web_page_preview=True,
            )
            return True
        except TelegramError as te:
            if "message is not modified" in str(te).lower():
                return True
            logger.warning(
                f"Failed to update receipt message {message_id} in chat {chat_id}: {te}"
            )
            return False
        except Exception as e:
            logger.warning(
                f"Unexpected error updating receipt message {message_id} in chat {chat_id}: {e}"
            )
            return False


telegram_gateway = TelegramGateway()