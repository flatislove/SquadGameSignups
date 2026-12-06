import html
import json
import logging
from aiogram import F, Router
from aiogram.enums import ParseMode
from aiogram.types import Message

logger = logging.getLogger("squad.bot.render")


def _build_demo_rich_html_table() -> str:
    rows = [
        ("Смена", "Локация", "Формат", "Статус"),
        ("Утро (08:00)", "Зал «Восход»", "Разминка и подача", "Подтверждено"),
        ("День (13:30)", "Площадка «Север»", "Тактика и приём", "В очереди"),
        ("Вечер (19:00)", "Арена «Юг»", "Контрольный сет", "Отменено"),
    ]

    tr_items: list[str] = []
    for row_idx, row in enumerate(rows):
        tag = "th" if row_idx == 0 else "td"
        cells_html = []
        for col_idx, val in enumerate(row):
            align = "left" if col_idx in (0, 1, 2) else "center"
            escaped = html.escape(val)
            cells_html.append(f'<{tag} align="{align}">{escaped}</{tag}>')
        tr_items.append("<tr>" + "".join(cells_html) + "</tr>")

    return (
        "<h3>Тестовая Rich-таблица</h3>"
        '<table bordered="true" striped="true">'
        + "".join(tr_items)
        + "</table>"
    )


def _build_demo_pre_fallback() -> str:
    return (
        "<b>Тестовая таблица (fallback)</b>\n"
        "<pre>"
        "Смена         | Локация          | Статус\n"
        "--------------+------------------+-------------\n"
        "Утро (08:00)  | Зал «Восход»     | Подтверждено\n"
        "День (13:30)  | Площадка «Север» | В очереди\n"
        "Вечер (19:00) | Арена «Юг»      | Отменено"
        "</pre>"
    )


def _build_rich_table_test_router() -> Router:
    router = Router(name="test_777_rich_table")

    @router.message(F.text == "777")
    async def on_777(message: Message) -> None:
        user_id = message.from_user.id if message.from_user else None
        username = message.from_user.username if message.from_user else None
        chat_id = message.chat.id

        logger.info(
            "INCOMING_MSG | msg_id=%s chat_id=%s user_id=%s username=%s text=%r",
            message.message_id,
            chat_id,
            user_id,
            username,
            message.text,
        )

        rich_html = _build_demo_rich_html_table()
        rich_message_payload = {"html": rich_html}

        logger.info(
            "RENDER_START | msg_id=%s chat_id=%s strategy=sendRichMessage_html payload=%s",
            message.message_id,
            chat_id,
            json.dumps(rich_message_payload, ensure_ascii=False),
        )

        try:
            raw_res = await message.bot.session.make_request(
                message.bot,
                method_name="sendRichMessage",  # type: ignore[arg-type]
                method_params={
                    "chat_id": chat_id,
                    "rich_message": json.dumps(rich_message_payload, ensure_ascii=False),
                },
            )
            sent_id = raw_res.get("message_id") if isinstance(raw_res, dict) else None
            logger.info(
                "RENDER_OK | trigger_msg_id=%s sent_msg_id=%s chat_id=%s strategy=sendRichMessage_html",
                message.message_id,
                sent_id,
                chat_id,
            )
            return
        except Exception as exc:
            logger.warning(
                "RENDER_FALLBACK | trigger_msg_id=%s chat_id=%s strategy=html_pre reason=%s",
                message.message_id,
                chat_id,
                repr(exc),
            )

        fallback_html = _build_demo_pre_fallback()
        sent = await message.answer(fallback_html, parse_mode=ParseMode.HTML)
        logger.info(
            "RENDER_OK | trigger_msg_id=%s sent_msg_id=%s chat_id=%s strategy=html_pre rendered_text=%r",
            message.message_id,
            sent.message_id,
            chat_id,
            fallback_html,
        )

    return router