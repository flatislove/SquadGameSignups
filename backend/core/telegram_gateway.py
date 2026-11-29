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


def _resolve_webapp_base_url(base_url: str | None = None) -> str:
    candidate = base_url or getattr(settings, "WEBAPP_BASE_URL", "")
    return str(candidate).strip().rstrip("/")


def _resolve_bot_username(bot_username: str | None = None) -> str:
    candidate = bot_username or getattr(settings, "BOT_USERNAME", "")
    return str(candidate).strip().lstrip("@")


def _encode_receipt_start_payload(
    evaluation,
    chat_id: int | str | None = None,
    message_id: int | str | None = None,
) -> str:
    if not evaluation and chat_id is None and message_id is None:
        return ""

    rec = getattr(evaluation, "receipt", None) if evaluation else None
    errors = (getattr(evaluation, "errors", None) or []) if evaluation else []

    paid_at_str = ""
    paid_at = getattr(rec, "paid_at", None) if rec else None
    if paid_at:
        paid_at_str = (
            paid_at.strftime("%d.%m.%Y %H:%M")
            if hasattr(paid_at, "strftime")
            else str(paid_at)[:16]
        )

    compact = {
        "v": 1 if (evaluation and getattr(evaluation, "is_valid", False)) else 0,
        "a": getattr(rec, "amount", None) if rec else None,
        "n": str(getattr(rec, "receipt_number", "") or "")[:32],
        "r": str(getattr(rec, "recipient", "") or "")[:40],
        "d": paid_at_str[:20],
        "e": [str(getattr(err, "message", err))[:80] for err in errors[:3]],
        "c": str(chat_id) if chat_id is not None else "",
        "m": int(message_id) if message_id is not None else None,
    }
    compact = {k: val for k, val in compact.items() if val not in (None, "", [])}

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

    raw_venue_name = (
        game_data.get("venue_name")
        if game_data.get("venue_name") is not None
        else game_data.get("loc_name")
    )
    venue_name = escape(str(raw_venue_name or "Уточняется").strip())
    map_link = str(game_data.get("map_link") or game_data.get("loc_link") or "").strip()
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
    limit = int(raw_limit or 0)
    roster_line = escape(f"{main_count}/{limit} Список; {reserve_count} резерв")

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

    base_param = f"receipt_{clean_receipt_id}"
    encoded_payload = _encode_receipt_start_payload(
        evaluation=evaluation,
        chat_id=chat_id,
        message_id=message_id,
    )
    if encoded_payload:
        candidate_param = f"{base_param}__{encoded_payload}"
        if len(candidate_param) <= settings.MAX_STARTAPP_LEN:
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


def build_receipt_message_text(
    tag: str,
    evaluation,
    paid_player_name: str | None = None,
    paid_amount: int | None = None,
) -> str:
    rec = evaluation.receipt
    lines = [
        escape(tag),
        "",
        f"💰 Сумма: <b>{escape(str(rec.amount))} ₸</b>" if rec.amount is not None else "💰 Сумма: не распознана",
        f"👤 Получатель: <b>{escape(rec.recipient)}</b>" if rec.recipient else "👤 Получатель: не распознан",
        f"🧾 № чека: <b>{escape(rec.receipt_number)}</b>" if rec.receipt_number else "🧾 № чека: не распознан",
    ]
    if rec.paid_at:
        lines.append(f"🕒 Дата и время: <b>{escape(rec.paid_at.strftime('%d.%m.%Y %H:%M'))}</b>")

    if not evaluation.is_valid and evaluation.errors:
        lines.append("")
        lines.append("<b>Причины:</b>")
        for err in evaluation.errors:
            lines.append(f"• {escape(err.message)}")

    if paid_player_name:
        amount_suffix = f" ({escape(str(paid_amount))} ₸)" if paid_amount is not None else ""
        lines.append("")
        lines.append(f"✅ Оплата успешно произведена: <b>{escape(paid_player_name)}</b>{amount_suffix}")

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
        receipt_url = build_receipt_page_url(
            receipt_id=receipt_id,
            base_url=self._webapp_base_url,
            bot_username=bot_username,
            evaluation=evaluation,
            chat_id=chat_id,
            message_id=message_id,
        )
        if not receipt_url:
            return None
        return InlineKeyboardMarkup([
            [InlineKeyboardButton(text=button_text, url=receipt_url)]
        ])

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
        text = build_receipt_message_text(result.tag, result.evaluation)
        reply_markup = self.build_receipt_markup(
            result.receipt_id,
            result.button_text,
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
            updated_markup = self.build_receipt_markup(
                result.receipt_id,
                result.button_text,
                bot_username=bot_username,
                evaluation=result.evaluation,
                chat_id=chat_id,
                message_id=msg.message_id,
            )
            if updated_markup and updated_markup != reply_markup:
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
    ) -> bool:
        if not self._bot or not chat_id or not message_id:
            return False

        updated_text = build_receipt_message_text(
            tag=tag,
            evaluation=evaluation,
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