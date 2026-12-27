from __future__ import annotations

from datetime import datetime, timezone
import html
import json
import logging
from typing import Any, Callable, Awaitable
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.games.models import SignupStatus
from backend.app.domains.signups.formatters import format_user_mention

logger = logging.getLogger(__name__)


class SignupNotifier:
    def __init__(
        self,
        session: AsyncSession,
        bot: Any | None = None,
        *,
        get_player_limit: Callable[[Any, UUID], Awaitable[int]],
        count_confirmed: Callable[[UUID], Awaitable[int]],
        repo: Any,
    ) -> None:
        self.session = session
        self.bot = bot
        self._get_player_limit = get_player_limit
        self._count_confirmed = count_confirmed
        self.repo = repo

    async def enqueue_outbox_event(
        self,
        *,
        event_type: str,
        aggregate_id: UUID,
        payload: dict[str, Any],
    ) -> None:
        try:
            async with self.session.begin_nested():
                await self.session.execute(
                    text("""
                        INSERT INTO public.outbox_events (
                            event_type,
                            aggregate_type,
                            aggregate_id,
                            payload,
                            status,
                            next_retry_at
                        )
                        VALUES (
                            :event_type,
                            'game',
                            CAST(:aggregate_id AS uuid),
                            CAST(:payload AS jsonb),
                            'pending',
                            timezone('utc'::text, now())
                        )
                    """),
                    {
                        "event_type": event_type,
                        "aggregate_id": str(aggregate_id),
                        "payload": json.dumps(payload),
                    },
                )
        except Exception:
            logger.warning(
                "Не удалось записать outbox-событие %s для игры %s",
                event_type,
                aggregate_id,
                exc_info=True,
            )

    async def enqueue_announcement_refresh_if_changed(
        self,
        *,
        game_id: UUID,
        before_counts: tuple[int, int],
        after_counts: tuple[int, int],
    ) -> None:
        if before_counts == after_counts:
            return
        confirmed_count, reserve_count = after_counts
        await self.enqueue_outbox_event(
            event_type="announcement.refresh",
            aggregate_id=game_id,
            payload={
                "game_id": str(game_id),
                "confirmed_count": confirmed_count,
                "reserve_count": reserve_count,
            },
        )

    async def notify_admins_dm(
        self,
        *,
        community_id: UUID,
        text_html: str,
    ) -> None:
        if self.bot is None:
            return
        admin_rows = (
            await self.session.execute(
                text("""
                    SELECT DISTINCT COALESCE(p.telegram_id, u.telegram_id) AS tg_id
                    FROM public.players p
                    LEFT JOIN public.users u ON u.id = p.user_id
                    WHERE p.community_id = CAST(:community_id AS uuid)
                      AND p.is_active = true
                      AND p.role IN ('creator', 'administrator')
                      AND COALESCE(p.telegram_id, u.telegram_id) IS NOT NULL
                """),
                {"community_id": str(community_id)},
            )
        ).mappings().all()

        for row in admin_rows:
            tg_id = row.get("tg_id")
            if not tg_id:
                continue
            try:
                await self.bot.send_message(
                    chat_id=int(tg_id),
                    text=text_html,
                    parse_mode="HTML",
                )
            except Exception:
                logger.exception(
                    "Не удалось отправить ЛС админу %s в сообществе %s",
                    tg_id,
                    community_id,
                )

    async def promote_first_reserve_and_notify(
        self,
        *,
        game: Any,
        community: Any,
        was_confirmed: bool,
    ) -> None:
        if not was_confirmed:
            return

        player_limit = await self._get_player_limit(game, community.id)
        confirmed_count = await self._count_confirmed(game.id)
        if confirmed_count >= player_limit:
            return

        promoted_signup: Any | None = None
        if hasattr(self.repo, "pop_or_get_first_reserve_signup"):
            promoted_signup = await self.repo.pop_or_get_first_reserve_signup(game.id)
        else:
            signups = await self.repo.list_game_signups(game.id)
            reserve_items = [
                item
                for item in signups
                if getattr(item, "signup_status", None) == SignupStatus.RESERVE.value
            ]
            if not reserve_items:
                return
            reserve_items.sort(
                key=lambda item: (
                    getattr(item, "created_at", None)
                    or datetime.max.replace(tzinfo=timezone.utc),
                    str(getattr(item, "id", "")),
                )
            )
            promoted_signup = reserve_items[0]

        if not promoted_signup:
            return

        promoted_signup_id = (
            promoted_signup.get("id")
            if isinstance(promoted_signup, dict)
            else getattr(promoted_signup, "id", None)
        )
        if not promoted_signup_id:
            return

        await self.repo.update_signup_status(
            game.id,
            promoted_signup_id,
            SignupStatus.CONFIRMED.value,
        )

        if isinstance(promoted_signup, dict):
            promoted_player_id = promoted_signup.get("player_id")
            tg_user_id = promoted_signup.get("tg_user_id")
            username = promoted_signup.get("telegram_username")
            display_name = promoted_signup.get("player_name") or promoted_signup.get("name")
        else:
            promoted_player_id = getattr(promoted_signup, "player_id", None)
            tg_user_id = getattr(promoted_signup, "tg_user_id", None)
            username = getattr(promoted_signup, "telegram_username", None)
            display_name = (
                getattr(promoted_signup, "player_name", None)
                or getattr(promoted_signup, "name", None)
            )

        if (tg_user_id is None or not display_name) and promoted_player_id:
            player_obj = await self.repo.get_community_player_by_id(
                community_id=community.id,
                player_id=promoted_player_id,
            )
            if player_obj:
                tg_user_id = tg_user_id or getattr(player_obj, "telegram_id", None)
                username = username or getattr(player_obj, "telegram_username", None)
                display_name = display_name or getattr(player_obj, "name", None)

        await self.send_reserve_promotion_message(
            community_id=community.id,
            chat_id=community.chat_id,
            game=game,
            tg_user_id=tg_user_id,
            username=username,
            display_name=display_name,
        )

    async def send_reserve_promotion_message(
        self,
        *,
        community_id: UUID,
        chat_id: int | None,
        game: Any,
        tg_user_id: int | None,
        username: str | None,
        display_name: str | None,
    ) -> None:
        title = html.escape(str(getattr(game, "title", "") or "игру"))
        game_date = html.escape(str(getattr(game, "game_date", "") or ""))
        date_part = f" ({game_date})" if game_date else ""
        mention = format_user_mention(
            tg_user_id=tg_user_id,
            username=username,
            display_name=display_name,
        )

        if self.bot is not None and tg_user_id:
            try:
                await self.bot.send_message(
                    chat_id=int(tg_user_id),
                    text=(
                        f"⚡ Освободилось место на игру «{title}»{date_part}!\n"
                        f"Вы переведены из резерва в основной список."
                    ),
                    parse_mode="HTML",
                )
            except Exception:
                logger.exception(
                    "Не удалось отправить ЛС о переводе из резерва игроку %s",
                    tg_user_id,
                )

        await self.notify_admins_dm(
            community_id=community_id,
            text_html=(
                f"🔄 Изменение основного списка на игру «{title}»{date_part}:\n"
                f"Из резерва поднят {mention}."
            ),
        )

        if self.bot is not None and chat_id:
            text_msg = (
                f"⚡ Освободилось место на игру «{title}»{date_part}!\n"
                f"{mention}, ты переведён из резерва в основной список."
            )
            try:
                await self.bot.send_message(
                    chat_id=chat_id,
                    text=text_msg,
                    parse_mode="HTML",
                )
            except Exception:
                logger.exception(
                    "Не удалось отправить уведомление о переводе из резерва в чат %s",
                    chat_id,
                )
