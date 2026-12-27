from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import html
import json
import logging
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.auth.models import User
from backend.app.domains.auth.repository import AuthRepository
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.communities.telegram_roles import (
    TelegramGroupRole,
    normalize_telegram_role,
    resolve_telegram_group_role,
)
from backend.app.domains.games.models import GameStatus, SignupStatus
from backend.app.domains.games.presets import resolve_community_preset
from backend.app.domains.players.models import Player
from backend.app.domains.signups.admin_service import SignupAdminService
from backend.app.domains.signups.payment_service import SignupPaymentService
from backend.app.domains.signups.repository import SignupsRepository
from backend.app.domains.signups.schemas import (
    SignupGamePagePayload,
    SignupGroupGame,
    SignupParticipant,
)

logger = logging.getLogger(__name__)

_DEFAULT_PLAYER_LIMIT = 18
_DEFAULT_ENTRY_FEE = Decimal("0.00")
_LATE_CANCEL_WINDOW_SECONDS = 3 * 3600
_CLOSED_GAME_STATUSES = frozenset({
    GameStatus.CLOSED.value,
    GameStatus.CANCELLED.value,
})
_STARTED_OR_UNAVAILABLE_STATUSES = frozenset({
    "live",
    "finished",
    GameStatus.CLOSED.value,
    GameStatus.CANCELLED.value,
})


def _parse_decimal_or_default(value: Any, default: Decimal) -> Decimal:
    if value is None:
        return default
    if isinstance(value, Decimal):
        return value if value.is_finite() else default
    try:
        parsed = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        return default
    return parsed if parsed.is_finite() else default


def _parse_int_or_default(value: Any, default: int) -> int:
    if value is None:
        return default
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return parsed if parsed > 0 else default


def _format_user_mention(
    *,
    tg_user_id: int | None,
    username: str | None,
    display_name: str | None,
) -> str:
    clean_username = (username or "").strip().lstrip("@")
    if clean_username:
        return f"@{clean_username}"
    safe_name = html.escape((display_name or "").strip() or f"tg_{tg_user_id or ''}")
    if tg_user_id:
        return f'<a href="tg://user?id={tg_user_id}">{safe_name}</a>'
    return safe_name


class SignupsService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = SignupsRepository(session)
        self.auth_repo = AuthRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)
        self.admin_service = SignupAdminService(
            session,
            bot=bot,
            on_promote_reserve=self._promote_first_reserve_and_notify,
            get_player_limit=self._get_game_player_limit,
            count_confirmed=self._count_confirmed_signups,
            create_signup_with_status=self._create_signup_with_status,
        )
        self.payment_service = SignupPaymentService(session, bot=bot)

    @staticmethod
    def _extract_preset_fields(
        preset: dict[str, Any] | None,
    ) -> tuple[Decimal, int, str, str]:
        raw_fee = preset.get("default_entry_fee") if preset else None
        raw_limit = preset.get("default_player_limit") if preset else None
        organizer_name = str((preset.get("organizer_name") if preset else None) or "").strip()
        payment_details = str((preset.get("payment_details") if preset else None) or "").strip()

        entry_fee = _parse_decimal_or_default(raw_fee, _DEFAULT_ENTRY_FEE)
        player_limit = _parse_int_or_default(raw_limit, _DEFAULT_PLAYER_LIMIT)
        return entry_fee, player_limit, organizer_name, payment_details

    async def _require_community_admin(
        self,
        *,
        community_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        if actor_tg_user_id is None:
            raise ForbiddenError("Недостаточно прав для выполнения действия")
        await self.communities_service.ensure_manager(community_id, actor_tg_user_id)

    async def _resolve_and_sync_player(
        self,
        *,
        community_id: UUID,
        chat_id: int,
        user_id: UUID,
        tg_user_id: int,
        telegram_username: str | None,
        display_name: str,
    ) -> Player:
        role = await resolve_telegram_group_role(
            self.bot,
            chat_id=chat_id,
            tg_user_id=tg_user_id,
        )
        return await self.repo.get_or_create_player(
            community_id=community_id,
            user_id=user_id,
            telegram_id=tg_user_id,
            telegram_username=telegram_username,
            display_name=display_name,
            role=role,
        )

    async def _get_game_player_limit(self, game: Any, community_id: UUID) -> int:
        preset = await resolve_community_preset(
            self.session,
            community_id,
            game.preset_id,
            raise_if_missing=False,
        )
        _, player_limit, _, _ = self._extract_preset_fields(preset)
        return player_limit

    async def _get_signup_counts(self, game_id: UUID) -> tuple[int, int]:
        signups = await self.repo.list_game_signups(game_id)
        confirmed = sum(
            1
            for item in signups
            if getattr(item, "signup_status", None) == SignupStatus.CONFIRMED.value
        )
        reserve = sum(
            1
            for item in signups
            if getattr(item, "signup_status", None) == SignupStatus.RESERVE.value
        )
        return confirmed, reserve

    async def _count_confirmed_signups(self, game_id: UUID) -> int:
        if hasattr(self.repo, "count_confirmed_signups"):
            return int(await self.repo.count_confirmed_signups(game_id))
        confirmed, _ = await self._get_signup_counts(game_id)
        return confirmed

    @staticmethod
    def _game_start_utc(game: Any) -> datetime | None:
        game_date = getattr(game, "game_date", None)
        start_time = getattr(game, "start_time", None)
        if game_date is None or start_time is None:
            return None
        dt = datetime.combine(game_date, start_time)
        if dt.tzinfo is None:
            return dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)

    async def _is_late_cancel(self, game: Any, now_utc: datetime) -> bool:
        start_utc = self._game_start_utc(game)
        if start_utc is None:
            return False
        return (start_utc - now_utc).total_seconds() <= _LATE_CANCEL_WINDOW_SECONDS

    async def _enqueue_outbox_event(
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
                            :aggregate_id,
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

    async def _enqueue_announcement_refresh_if_changed(
        self,
        *,
        game_id: UUID,
        before_counts: tuple[int, int],
        after_counts: tuple[int, int],
    ) -> None:
        if before_counts == after_counts:
            return
        confirmed_count, reserve_count = after_counts
        await self._enqueue_outbox_event(
            event_type="announcement.refresh",
            aggregate_id=game_id,
            payload={
                "game_id": str(game_id),
                "confirmed_count": confirmed_count,
                "reserve_count": reserve_count,
            },
        )

    async def _create_signup_with_status(
        self,
        *,
        game_id: UUID,
        community_id: UUID,
        player_id: UUID,
        target_status: str,
        suggested_by_player_id: UUID | None = None,
    ) -> Any:
        created = await self.repo.create_signup(
            game_id=game_id,
            community_id=community_id,
            player_id=player_id,
            signup_status=target_status,
            suggested_by_player_id=suggested_by_player_id,
        )
        signup_id = getattr(created, "id", None)
        current_status = getattr(created, "signup_status", None)
        if signup_id and current_status != target_status:
            await self.repo.update_signup_status(game_id, signup_id, target_status)
        return created

    async def _notify_admins_dm(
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
                    WHERE p.community_id = :community_id
                      AND p.is_active = true
                      AND p.role IN ('creator', 'administrator')
                      AND COALESCE(p.telegram_id, u.telegram_id) IS NOT NULL
                """),
                {"community_id": community_id},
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

    async def _promote_first_reserve_and_notify(
        self,
        *,
        game: Any,
        community: Any,
        was_confirmed: bool,
    ) -> None:
        if not was_confirmed:
            return

        player_limit = await self._get_game_player_limit(game, community.id)
        confirmed_count = await self._count_confirmed_signups(game.id)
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
                    getattr(item, "created_at", None) or datetime.max.replace(tzinfo=timezone.utc),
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

        await self._send_reserve_promotion_message(
            community_id=community.id,
            chat_id=community.chat_id,
            game=game,
            tg_user_id=tg_user_id,
            username=username,
            display_name=display_name,
        )

    async def _send_reserve_promotion_message(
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
        mention = _format_user_mention(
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

        await self._notify_admins_dm(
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

    async def get_or_create_current_user(self, tg_user_id: int) -> User:
        user = await self.auth_repo.get_by_tg_user_id(tg_user_id)
        if user is not None:
            return user
        created = await self.auth_repo.upsert_from_telegram(
            tg_user_id=tg_user_id,
            first_name="Player",
            username=None,
        )
        await self.session.commit()
        return created

    async def get_available_games(
        self,
        *,
        community_id: UUID | None = None,
        tg_user_id: int | None = None,
    ) -> list[SignupGroupGame]:
        if community_id is not None:
            if tg_user_id is None:
                raise ForbiddenError("Требуется авторизация через Telegram")
            await self.communities_service.ensure_member(community_id, tg_user_id)
            return await self.repo.list_available_games([community_id])

        active_ids = await self.repo.get_active_community_ids()
        if not active_ids or tg_user_id is None:
            return []

        async def _is_member(cid: UUID) -> UUID | None:
            try:
                await self.communities_service.ensure_member(cid, tg_user_id)
                return cid
            except ForbiddenError:
                return None

        checked = await asyncio.gather(*(_is_member(cid) for cid in active_ids))
        accessible_ids = [cid for cid in checked if cid is not None]
        if not accessible_ids:
            return []
        return await self.repo.list_available_games(accessible_ids)

    async def list_game_signups(
        self,
        game_id: UUID,
        *,
        tg_user_id: int | None = None,
    ) -> list[SignupParticipant]:
        loaded = await self.repo.get_game_context(game_id)
        if not loaded:
            raise NotFoundError("Игра не найдена")
        game, _, _ = loaded
        if tg_user_id is None:
            raise ForbiddenError("Требуется авторизация через Telegram")
        await self.communities_service.ensure_member(game.community_id, tg_user_id)
        return await self.repo.list_game_signups(game.id)

    async def get_game_details(
        self,
        *,
        game_id: UUID,
        user_id: UUID,
        tg_user_id: int,
        telegram_username: str | None = None,
        display_name: str | None = None,
    ) -> SignupGamePagePayload:
        loaded = await self.repo.get_game_context(game_id)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, venue = loaded
        await self.communities_service.ensure_member(community.id, tg_user_id)

        resolved_role = await resolve_telegram_group_role(
            self.bot,
            chat_id=community.chat_id,
            tg_user_id=tg_user_id,
        )
        current_role: TelegramGroupRole | None = resolved_role

        if resolved_role is not None:
            clean_name = (
                (display_name or "").strip()
                or (telegram_username or "").strip()
                or f"tg_{tg_user_id}"
            )
            player = await self.repo.get_or_create_player(
                community_id=community.id,
                user_id=user_id,
                telegram_id=tg_user_id,
                telegram_username=telegram_username,
                display_name=clean_name,
                role=resolved_role,
            )
            current_role = normalize_telegram_role(player.role)
            await self.session.commit()

        preset = await resolve_community_preset(
            self.session,
            community.id,
            game.preset_id,
            raise_if_missing=False,
        )
        entry_fee, player_limit, organizer_name, payment_details = self._extract_preset_fields(
            preset
        )

        signups = await self.repo.list_game_signups(game.id)
        game_dto = SignupGroupGame(
            id=game.id,
            title=game.title or community.title,
            community_name=community.title,
            venue_name=venue.name if venue else "Площадка не указана",
            game_date=game.game_date,
            start_time=game.start_time,
            end_time=game.end_time,
            entry_fee=entry_fee,
            organizer_name=organizer_name,
            payment_details=payment_details,
            player_limit=player_limit,
            signups_count=len(signups),
        )

        return SignupGamePagePayload(
            game=game_dto,
            signups=signups,
            current_tg_user_id=tg_user_id,
            current_player_role=current_role,
        )

    async def signup_for_game(
        self,
        *,
        game_id: UUID,
        user_id: UUID,
        tg_user_id: int,
        telegram_username: str | None,
        display_name: str,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self.communities_service.ensure_member(community.id, tg_user_id)

        game_status = str(getattr(game, "status", "") or "").strip().lower()
        if game_status in _STARTED_OR_UNAVAILABLE_STATUSES:
            raise ConflictError("Запись на начатую или завершённую игру закрыта")
        if game_status != GameStatus.OPEN.value:
            raise ConflictError("Запись на эту игру закрыта")

        player = await self._resolve_and_sync_player(
            community_id=community.id,
            chat_id=community.chat_id,
            user_id=user_id,
            tg_user_id=tg_user_id,
            telegram_username=telegram_username,
            display_name=display_name,
        )

        existing = await self.repo.get_active_signup_by_player(
            game.id,
            player.id,
            for_update=True,
        )
        if existing:
            await self.session.commit()
            return

        before_counts = await self._get_signup_counts(game.id)
        player_limit = await self._get_game_player_limit(game, community.id)
        confirmed_count, _ = before_counts
        target_status = (
            SignupStatus.RESERVE.value
            if confirmed_count >= player_limit
            else SignupStatus.CONFIRMED.value
        )

        await self._create_signup_with_status(
            game_id=game.id,
            community_id=community.id,
            player_id=player.id,
            target_status=target_status,
        )
        after_counts = await self._get_signup_counts(game.id)
        await self._enqueue_announcement_refresh_if_changed(
            game_id=game.id,
            before_counts=before_counts,
            after_counts=after_counts,
        )
        await self.session.commit()

    async def suggest_player_for_game(
        self,
        *,
        game_id: UUID,
        target_player_id: UUID | None = None,
        target_player_name: str | None = None,
        suggester_user_id: UUID,
        suggester_tg_user_id: int,
        suggester_username: str | None,
        suggester_display_name: str,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self.communities_service.ensure_member(community.id, suggester_tg_user_id)

        game_status = str(getattr(game, "status", "") or "").strip().lower()
        if game_status in _CLOSED_GAME_STATUSES:
            raise ConflictError("Предложение игроков для закрытой игры недоступно")

        suggester = await self._resolve_and_sync_player(
            community_id=community.id,
            chat_id=community.chat_id,
            user_id=suggester_user_id,
            tg_user_id=suggester_tg_user_id,
            telegram_username=suggester_username,
            display_name=suggester_display_name,
        )

        target_player: Player | None = None
        if target_player_id is not None:
            target_player = await self.repo.get_community_player_by_id(
                community_id=community.id,
                player_id=target_player_id,
            )
            if target_player is None:
                raise NotFoundError("Предлагаемый игрок не найден в группе")
        else:
            clean_name = (target_player_name or "").strip()
            if not clean_name:
                raise ConflictError("Укажите имя предлагаемого игрока")
            now_ts = datetime.now(timezone.utc)
            guest_id = uuid4()
            await self.session.execute(
                text("""
                    INSERT INTO public.players (
                        id,
                        community_id,
                        user_id,
                        telegram_id,
                        telegram_username,
                        name,
                        role,
                        is_active,
                        created_at,
                        updated_at
                    )
                    VALUES (
                        :id,
                        :community_id,
                        NULL,
                        NULL,
                        NULL,
                        :name,
                        'member',
                        true,
                        :now_ts,
                        :now_ts
                    )
                """),
                {
                    "id": guest_id,
                    "community_id": community.id,
                    "name": clean_name,
                    "now_ts": now_ts,
                },
            )
            target_player = await self.repo.get_community_player_by_id(
                community_id=community.id,
                player_id=guest_id,
            )
            if target_player is None:
                target_player = Player(
                    id=guest_id,
                    community_id=community.id,
                    name=clean_name,
                    role="member",
                    is_active=True,
                )

        existing = await self.repo.get_active_signup_by_player(
            game.id,
            target_player.id,
            for_update=True,
        )
        if existing:
            raise ConflictError("Игрок уже присутствует в списке этой игры")

        await self._create_signup_with_status(
            game_id=game.id,
            community_id=community.id,
            player_id=target_player.id,
            target_status="suggested",
            suggested_by_player_id=suggester.id,
        )
        await self._enqueue_outbox_event(
            event_type="signup.suggested",
            aggregate_id=game.id,
            payload={
                "game_id": str(game.id),
                "player_id": str(target_player.id),
                "player_name": target_player.name,
                "suggested_by_player_id": str(suggester.id),
            },
        )
        await self.session.commit()

    async def cancel_signup(
        self,
        *,
        game_id: UUID,
        user_id: UUID,
        tg_user_id: int,
        telegram_username: str | None,
        display_name: str,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self.communities_service.ensure_member(community.id, tg_user_id)

        game_status = str(getattr(game, "status", "") or "").strip().lower()
        if game_status in _CLOSED_GAME_STATUSES:
            raise ConflictError(
                "Изменение записи для завершённой или отменённой игры недоступно"
            )

        player = await self._resolve_and_sync_player(
            community_id=community.id,
            chat_id=community.chat_id,
            user_id=user_id,
            tg_user_id=tg_user_id,
            telegram_username=telegram_username,
            display_name=display_name,
        )

        before_counts = await self._get_signup_counts(game.id)
        existing = await self.repo.get_active_signup_by_player(
            game.id,
            player.id,
            for_update=True,
        )
        existing_status = getattr(existing, "signup_status", None)
        was_confirmed = existing_status == SignupStatus.CONFIRMED.value
        payment_status = str(getattr(existing, "payment_status", "") or "").lower()
        was_paid = payment_status in {"approved", "paid"}

        now_utc = datetime.now(timezone.utc)
        is_late = was_confirmed and await self._is_late_cancel(game, now_utc)

        await self.repo.cancel_signup(
            game.id,
            player.id,
            late_cancel_penalty=is_late,
        )

        if existing is not None:
            signup_id = getattr(existing, "id", None)
            try:
                async with self.session.begin_nested():
                    await self.session.execute(
                        text("""
                            UPDATE public.game_signups
                            SET
                                cancelled_at = :cancelled_at,
                                late_cancel = :late_cancel,
                                refund_resolution = CASE
                                    WHEN :was_paid THEN 'pending'::public.refund_resolution_type
                                    ELSE refund_resolution
                                END
                            WHERE id = :signup_id
                        """),
                        {
                            "signup_id": signup_id,
                            "cancelled_at": now_utc,
                            "late_cancel": is_late,
                            "was_paid": was_paid,
                        },
                    )
            except Exception:
                logger.debug(
                    "Доп. поля отмены отсутствуют в public.game_signups, пропускаем",
                    exc_info=True,
                )

        if is_late:
            try:
                async with self.session.begin_nested():
                    await self.session.execute(
                        text("""
                            UPDATE public.players
                            SET late_cancels_count = late_cancels_count + 1
                            WHERE id = :player_id
                        """),
                        {"player_id": player.id},
                    )
            except Exception:
                logger.debug(
                    "Колонка late_cancels_count отсутствует в public.players, пропускаем",
                    exc_info=True,
                )
            await self._notify_admins_dm(
                community_id=community.id,
                text_html=(
                    f"⚠️ Поздняя отмена (менее 3 часов до старта) на игру «{html.escape(game.title or community.title)}»:\n"
                    f"{_format_user_mention(tg_user_id=tg_user_id, username=telegram_username, display_name=display_name)}."
                ),
            )

        if was_paid:
            await self._enqueue_outbox_event(
                event_type="signup.refund_requested",
                aggregate_id=game.id,
                payload={
                    "game_id": str(game.id),
                    "player_id": str(player.id),
                    "signup_id": str(getattr(existing, "id", "")),
                    "late_cancel": is_late,
                },
            )

        await self._promote_first_reserve_and_notify(
            game=game,
            community=community,
            was_confirmed=was_confirmed,
        )
        after_counts = await self._get_signup_counts(game.id)
        await self._enqueue_announcement_refresh_if_changed(
            game_id=game.id,
            before_counts=before_counts,
            after_counts=after_counts,
        )
        await self.session.commit()

    async def add_player_to_game(
        self,
        *,
        game_id: UUID,
        player_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        return await self.admin_service.add_player_to_game(
            game_id=game_id,
            player_id=player_id,
            actor_tg_user_id=actor_tg_user_id,
        )

    async def remove_signup_entry(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        return await self.admin_service.remove_signup_entry(
            game_id=game_id,
            signup_id=signup_id,
            actor_tg_user_id=actor_tg_user_id,
        )

    async def change_signup_status(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        signup_status: str,
        actor_tg_user_id: int | None = None,
    ) -> None:
        return await self.admin_service.change_signup_status(
            game_id=game_id,
            signup_id=signup_id,
            signup_status=signup_status,
            actor_tg_user_id=actor_tg_user_id,
        )

    async def mark_signup_paid(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> dict[str, Any]:
        return await self.payment_service.mark_signup_paid(
            game_id=game_id,
            signup_id=signup_id,
            actor_tg_user_id=actor_tg_user_id,
        )

    async def refund_to_balance(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> dict:
        return await self.payment_service.refund_to_balance(
            game_id=game_id,
            signup_id=signup_id,
            actor_tg_user_id=actor_tg_user_id,
        )

    async def change_payment_status(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        payment_status: str,
        actor_tg_user_id: int | None = None,
    ) -> None:
        return await self.payment_service.change_payment_status(
            game_id=game_id,
            signup_id=signup_id,
            payment_status=payment_status,
            actor_tg_user_id=actor_tg_user_id,
        )
