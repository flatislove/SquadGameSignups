from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from decimal import Decimal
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
from backend.app.domains.games.models import GameStatus, PaymentStatus, SignupStatus
from backend.app.domains.games.presets import resolve_community_preset
from backend.app.domains.players.models import Player
from backend.app.domains.signups.admin_service import SignupAdminService
from backend.app.domains.signups.formatters import (
    game_start_utc,
    parse_decimal_or_default,
    parse_int_or_default,
)
from backend.app.domains.signups.models import SignupKind
from backend.app.domains.signups.notifications import SignupNotifier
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
_DEFAULT_PAYMENT_DEADLINE_HOURS = 12
_DEFAULT_LATE_PAYMENT_GRACE_MINUTES = 60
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


class SignupsService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = SignupsRepository(session)
        self.auth_repo = AuthRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)
        self.notifier = SignupNotifier(
            session,
            bot=bot,
            get_player_limit=self._get_game_player_limit,
            count_confirmed=self._count_confirmed_signups,
            repo=self.repo,
        )
        self.admin_service = SignupAdminService(
            session,
            bot=bot,
            on_promote_reserve=self.notifier.promote_first_reserve_and_notify,
            get_player_limit=self._get_game_player_limit,
            count_confirmed=self._count_confirmed_signups,
            create_signup_with_status=self._create_signup_with_status,
        )
        self.payment_service = SignupPaymentService(session, bot=bot)

    @staticmethod
    def _extract_preset_fields(
        preset: dict[str, Any] | None,
    ) -> tuple[Decimal, int, int, str, str, dict[str, Any]]:
        raw_fee = preset.get("default_entry_fee") if preset else None
        raw_limit = preset.get("default_player_limit") if preset else None
        preset_settings = dict((preset.get("settings") if preset else None) or {})
        wildcard_slots = parse_int_or_default(preset_settings.get("wildcard_slots"), 0)
        organizer_name = str((preset.get("organizer_name") if preset else None) or "").strip()
        payment_details = str((preset.get("payment_details") if preset else None) or "").strip()

        entry_fee = parse_decimal_or_default(raw_fee, _DEFAULT_ENTRY_FEE)
        player_limit = parse_int_or_default(raw_limit, _DEFAULT_PLAYER_LIMIT)
        if wildcard_slots >= player_limit:
            wildcard_slots = max(0, player_limit - 1)
        return entry_fee, player_limit, wildcard_slots, organizer_name, payment_details, preset_settings

    @staticmethod
    def _merged_game_settings(game: Any, preset_settings: dict[str, Any]) -> dict[str, Any]:
        override = getattr(game, "settings_override", None)
        merged = dict(preset_settings)
        if isinstance(override, dict):
            merged.update(override)
        return merged

    @staticmethod
    def _compute_payment_due_at(
        *,
        game: Any,
        settings: dict[str, Any],
        now_utc: datetime,
    ) -> datetime | None:
        deadline_hours = parse_int_or_default(
            settings.get("payment_deadline_hours"),
            _DEFAULT_PAYMENT_DEADLINE_HOURS,
        )
        grace_minutes = parse_int_or_default(
            settings.get("late_payment_grace_minutes"),
            _DEFAULT_LATE_PAYMENT_GRACE_MINUTES,
        )
        start_utc = game_start_utc(game)
        if start_utc is None:
            return now_utc + timedelta(minutes=max(1, grace_minutes))

        deadline_at = start_utc - timedelta(hours=max(0, deadline_hours))
        if now_utc <= deadline_at:
            return deadline_at

        grace_due = now_utc + timedelta(minutes=max(1, grace_minutes))
        return min(grace_due, start_utc)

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
        _, player_limit, wildcard_slots, _, _, _ = self._extract_preset_fields(preset)
        merged = self._merged_game_settings(game, (preset.get("settings") if preset else None) or {})
        override_wildcard = parse_int_or_default(merged.get("wildcard_slots"), wildcard_slots)
        effective_wildcard = min(max(0, override_wildcard), max(0, player_limit - 1))
        return max(0, player_limit - effective_wildcard)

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

    async def _create_signup_with_status(
        self,
        *,
        game_id: UUID,
        community_id: UUID,
        player_id: UUID,
        target_status: str,
        signup_kind: str = SignupKind.MEMBER.value,
        suggested_by_player_id: UUID | None = None,
        is_voluntary_reserve: bool = False,
        payment_due_at: datetime | None = None,
    ) -> Any:
        created = await self.repo.create_signup(
            game_id=game_id,
            community_id=community_id,
            player_id=player_id,
            signup_kind=signup_kind,
            signup_status=target_status,
            suggested_by_player_id=suggested_by_player_id,
            is_voluntary_reserve=is_voluntary_reserve,
            payment_due_at=payment_due_at,
        )
        signup_id = getattr(created, "id", None)
        current_status = getattr(created, "signup_status", None)
        if signup_id and current_status != target_status:
            await self.repo.update_signup_status(
                game_id,
                signup_id,
                target_status,
                payment_due_at=payment_due_at,
            )
        return created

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
        entry_fee, player_limit, wildcard_slots, organizer_name, payment_details, _ = (
            self._extract_preset_fields(preset)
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
            wildcard_slots=wildcard_slots,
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
        voluntary_reserve: bool = False,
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

        preset = await resolve_community_preset(
            self.session,
            community.id,
            game.preset_id,
            raise_if_missing=False,
        )
        _, _, _, _, _, preset_settings = self._extract_preset_fields(preset)
        merged_settings = self._merged_game_settings(game, preset_settings)
        community_settings = getattr(community, "settings", None) or {}

        payment_mode = str(
            community_settings.get("payment_policy_mode")
            or merged_settings.get("payment_policy_mode")
            or "none"
        ).strip().lower()
        allow_voluntary_reserve = bool(
            community_settings.get("allow_voluntary_reserve", True)
        )

        before_counts = await self._get_signup_counts(game.id)
        open_main_limit = await self._get_game_player_limit(game, community.id)
        confirmed_count, _ = before_counts
        now_utc = datetime.now(timezone.utc)

        is_vol_reserve = bool(voluntary_reserve and allow_voluntary_reserve)
        if is_vol_reserve:
            target_status = SignupStatus.RESERVE.value
            payment_due_at = None
        elif payment_mode == "prepay_only" and hasattr(SignupStatus, "PENDING_PAYMENT"):
            target_status = SignupStatus.PENDING_PAYMENT.value
            payment_due_at = self._compute_payment_due_at(
                game=game,
                settings=merged_settings,
                now_utc=now_utc,
            )
        elif confirmed_count >= open_main_limit:
            target_status = SignupStatus.RESERVE.value
            payment_due_at = None
        else:
            target_status = SignupStatus.CONFIRMED.value
            payment_due_at = (
                self._compute_payment_due_at(
                    game=game,
                    settings=merged_settings,
                    now_utc=now_utc,
                )
                if payment_mode == "deadline"
                else None
            )

        await self._create_signup_with_status(
            game_id=game.id,
            community_id=community.id,
            player_id=player.id,
            target_status=target_status,
            signup_kind=SignupKind.MEMBER.value,
            is_voluntary_reserve=is_vol_reserve,
            payment_due_at=payment_due_at,
        )
        after_counts = await self._get_signup_counts(game.id)
        await self.notifier.enqueue_announcement_refresh_if_changed(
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

        community_settings = getattr(community, "settings", None) or {}
        max_suggested = parse_int_or_default(
            community_settings.get("max_suggested_players"),
            0,
        )
        if max_suggested > 0 and hasattr(self.repo, "count_suggested_signups"):
            current_suggested = await self.repo.count_suggested_signups(game.id)
            if current_suggested >= max_suggested:
                raise ConflictError("Достигнут лимит предложенных игроков (+1) на игру")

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

        require_approval = bool(community_settings.get("require_guest_approval", False))
        target_status = (
            SignupStatus.PENDING_APPROVAL.value
            if require_approval and hasattr(SignupStatus, "PENDING_APPROVAL")
            else SignupStatus.SUGGESTED.value
        )

        await self._create_signup_with_status(
            game_id=game.id,
            community_id=community.id,
            player_id=target_player.id,
            target_status=target_status,
            signup_kind=SignupKind.GUEST_PLUS_ONE.value,
            suggested_by_player_id=suggester.id,
        )
        await self.notifier.enqueue_outbox_event(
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
        if existing is None:
            await self.session.commit()
            return

        if getattr(existing, "signup_kind", None) == SignupKind.GUEST_PLUS_ONE.value:
            raise ForbiddenError("Независимый +1 может отменить или удалить только администратор")

        existing_status = getattr(existing, "signup_status", None)
        was_confirmed = existing_status == SignupStatus.CONFIRMED.value
        payment_status = str(getattr(existing, "payment_status", "") or "").lower()
        was_paid = payment_status in {"approved", "paid", "deposit"}

        now_utc = datetime.now(timezone.utc)
        await self.repo.cancel_signup(game.id, player.id)

        signup_id = getattr(existing, "id", None)
        try:
            async with self.session.begin_nested():
                await self.session.execute(
                    text("""
                        UPDATE public.game_signups
                        SET
                            cancelled_at = :cancelled_at,
                            late_cancel = false,
                            payment_due_at = NULL,
                            promo_response_due_at = NULL,
                            refund_resolution = CASE
                                WHEN :was_paid THEN 'pending'::public.refund_resolution_type
                                ELSE refund_resolution
                            END,
                            payment_status = CASE
                                WHEN :was_paid THEN :refund_pending::public.payment_status
                                ELSE payment_status
                            END
                        WHERE id = :signup_id
                    """),
                    {
                        "signup_id": signup_id,
                        "cancelled_at": now_utc,
                        "was_paid": was_paid,
                        "refund_pending": PaymentStatus.REFUND_PENDING.value,
                    },
                )
        except Exception:
            logger.debug(
                "Доп. поля отмены отсутствуют в public.game_signups, пропускаем",
                exc_info=True,
            )

        if was_paid:
            await self.notifier.enqueue_outbox_event(
                event_type="signup.refund_requested",
                aggregate_id=game.id,
                payload={
                    "game_id": str(game.id),
                    "player_id": str(player.id),
                    "signup_id": str(signup_id or ""),
                },
            )

        await self.notifier.promote_first_reserve_and_notify(
            game=game,
            community=community,
            was_confirmed=was_confirmed,
        )
        after_counts = await self._get_signup_counts(game.id)
        await self.notifier.enqueue_announcement_refresh_if_changed(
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
        payment_due_at: datetime | None = None,
        clear_due_at: bool = False,
        actor_tg_user_id: int | None = None,
    ) -> None:
        return await self.payment_service.change_payment_status(
            game_id=game_id,
            signup_id=signup_id,
            payment_status=payment_status,
            payment_due_at=payment_due_at,
            clear_due_at=clear_due_at,
            actor_tg_user_id=actor_tg_user_id,
        )
