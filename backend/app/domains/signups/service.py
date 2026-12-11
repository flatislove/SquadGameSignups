from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any
import uuid
from uuid import UUID

from sqlalchemy import select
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
from backend.app.domains.finance.models import PlayerGroupDeposits
from backend.app.domains.finance.service import FinanceService
from backend.app.domains.games.models import GameStatus, PaymentStatus, SignupStatus
from backend.app.domains.games.presets import resolve_community_preset
from backend.app.domains.players.models import Player
from backend.app.domains.signups.repository import SignupsRepository
from backend.app.domains.signups.schemas import (
    SignupGamePagePayload,
    SignupGroupGame,
    SignupParticipant,
)

_DEFAULT_PLAYER_LIMIT = 18
_DEFAULT_ENTRY_FEE = Decimal("0.00")
_CLOSED_GAME_STATUSES = frozenset({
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


class SignupsService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = SignupsRepository(session)
        self.auth_repo = AuthRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)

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
            if tg_user_id is not None:
                await self.communities_service.ensure_member(community_id, tg_user_id)
            return await self.repo.list_available_games([community_id])

        active_ids = await self.repo.get_active_community_ids()
        if not active_ids:
            return []

        if tg_user_id is None:
            return await self.repo.list_available_games(active_ids)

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
        if tg_user_id is not None:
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

        if game.status != GameStatus.OPEN.value:
            raise ConflictError("Запись на эту игру закрыта")

        player = await self._resolve_and_sync_player(
            community_id=community.id,
            chat_id=community.chat_id,
            user_id=user_id,
            tg_user_id=tg_user_id,
            telegram_username=telegram_username,
            display_name=display_name,
        )

        existing = await self.repo.get_active_signup_by_player(game.id, player.id)
        if existing:
            await self.session.commit()
            return

        preset = await resolve_community_preset(
            self.session,
            community.id,
            game.preset_id,
            raise_if_missing=False,
        )
        _, player_limit, _, _ = self._extract_preset_fields(preset)

        active_count = await self.repo.count_active_signups(game.id)
        if active_count >= player_limit:
            raise ConflictError("Свободных мест больше нет")

        await self.repo.create_signup(
            game_id=game.id,
            community_id=community.id,
            player_id=player.id,
        )
        await self.session.commit()

    async def cancel_signup(
        self, *,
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

        if game.status in _CLOSED_GAME_STATUSES:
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

        await self.repo.cancel_signup(game.id, player.id)
        await self.session.commit()

    async def add_player_to_game(
        self,
        *,
        game_id: UUID,
        player_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self._require_community_admin(
            community_id=community.id,
            actor_tg_user_id=actor_tg_user_id,
        )

        player = await self.repo.get_community_player_by_id(
            community_id=community.id,
            player_id=player_id,
        )
        if not player:
            raise NotFoundError("Игрок не найден в сообществе")

        existing = await self.repo.get_active_signup_by_player(game.id, player.id)
        if existing:
            await self.session.commit()
            return

        await self.repo.create_signup(
            game_id=game.id,
            community_id=community.id,
            player_id=player.id,
        )
        await self.session.commit()

    async def remove_signup_entry(
        self, *,
        game_id: UUID,
        signup_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self._require_community_admin(
            community_id=community.id,
            actor_tg_user_id=actor_tg_user_id,
        )

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise NotFoundError("Запись участника не найдена")

        await self.repo.cancel_signup(game.id, signup.player_id)
        await self.session.commit()

    async def mark_signup_paid(
        self, *,
        game_id: UUID,
        signup_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        await self.change_payment_status(
            game_id=game_id,
            signup_id=signup_id,
            payment_status=PaymentStatus.APPROVED.value,
            actor_tg_user_id=actor_tg_user_id,
        )

    async def refund_to_balance(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> dict:
        """Refund game payment to player balance."""
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")
        game, community, _ = loaded

        await self._require_community_admin(
            community_id=community.id,
            actor_tg_user_id=actor_tg_user_id,
        )

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise NotFoundError("Запись участника не найдена")

        preset = await resolve_community_preset(
            self.session,
            community.id,
            game.preset_id,
            raise_if_missing=False,
        )
        entry_fee, _, _, _ = self._extract_preset_fields(preset)
        amount = float(entry_fee)
        if amount <= 0:
            raise ConflictError("Сумма взноса для возврата отсутствует")

        finance_service = FinanceService(self.session, bot=self.bot)

        async with self.session.begin_nested():
            stmt = (
                select(PlayerGroupDeposits)
                .where(
                    PlayerGroupDeposits.community_id == community.id,
                    PlayerGroupDeposits.player_id == signup.player_id,
                )
                .with_for_update()
            )
            result = await self.session.execute(stmt)
            deposit = result.scalar_one_or_none()
            current_balance = float(deposit.balance or 0.0) if deposit else 0.0
            new_balance = round(current_balance + amount, 2)

            if deposit:
                deposit.balance = new_balance
                deposit.updated_at = datetime.now(timezone.utc)
            else:
                self.session.add(
                    PlayerGroupDeposits(
                        id=uuid.uuid4(),
                        community_id=community.id,
                        player_id=signup.player_id,
                        balance=new_balance,
                    )
                )

            txn_result = await finance_service.repo.create_deposit_transaction(
                community_id=community.id,
                player_id=signup.player_id,
                amount=amount,
                txn_type="refund",
                game_id=game.id,
                game_signup_id=signup_id,
            )

        await self.session.commit()

        return {
            "new_balance": new_balance,
            "transaction": txn_result,
            "refunded_amount": amount,
        }

    async def change_signup_status(
        self, *,
        game_id: UUID,
        signup_id: UUID,
        signup_status: str,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self._require_community_admin(
            community_id=community.id,
            actor_tg_user_id=actor_tg_user_id,
        )

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise NotFoundError("Запись участника не найдена")

        if signup.signup_status == SignupStatus.CANCELLED.value:
            raise ConflictError("Нельзя изменить статус отменённой записи")

        if signup_status not in {SignupStatus.CONFIRMED.value, SignupStatus.RESERVE.value}:
            raise ConflictError("Статус записи может быть только 'confirmed' или 'reserve'")

        await self.repo.update_signup_status(game.id, signup_id, signup_status)
        await self.session.commit()

    async def change_payment_status(
        self, *,
        game_id: UUID,
        signup_id: UUID,
        payment_status: str,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self._require_community_admin(
            community_id=community.id,
            actor_tg_user_id=actor_tg_user_id,
        )

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise NotFoundError("Запись участника не найдена")

        if payment_status not in {
            PaymentStatus.UNPAID.value,
            PaymentStatus.PENDING.value,
            PaymentStatus.APPROVED.value,
            PaymentStatus.REJECTED.value,
        }:
            raise ConflictError("Неизвестный статус оплаты")

        await self.repo.update_payment_status(game.id, signup_id, payment_status)
        await self.session.commit()
