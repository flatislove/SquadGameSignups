from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import logging
from typing import Any
import uuid
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.finance.models import (
    DepositTxnStatus,
    DepositTxnType,
    PlayerGroupDeposits,
)
from backend.app.domains.finance.service import FinanceService
from backend.app.domains.games.models import PaymentStatus, RefundResolutionType, SignupStatus
from backend.app.domains.games.presets import resolve_community_preset
from backend.app.domains.signups.formatters import parse_int_or_default
from backend.app.domains.signups.repository import SignupsRepository

logger = logging.getLogger(__name__)

_DEFAULT_ENTRY_FEE = Decimal("0.00")
_DEFAULT_PLAYER_LIMIT = 18
_ALLOWED_PAYMENT_STATUSES = frozenset(item.value for item in PaymentStatus)
_ADMIN_ONLY_PAYMENT_STATUSES = frozenset(
    value
    for value in (
        getattr(PaymentStatus, "WAIVED", None),
        getattr(PaymentStatus, "REFUNDED", None),
        PaymentStatus.UNPAID.value,
    )
    if value is not None
)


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


class SignupPaymentService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = SignupsRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)

    async def _require_community_admin(
        self,
        *,
        community_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        if actor_tg_user_id is None:
            raise ForbiddenError("Недостаточно прав для выполнения действия")
        await self.communities_service.ensure_manager(community_id, actor_tg_user_id)

    async def _is_own_signup(
        self,
        *,
        community_id: UUID,
        signup: Any,
        actor_tg_user_id: int | None,
    ) -> bool:
        if actor_tg_user_id is None:
            return False
        direct_tg_id = getattr(signup, "tg_user_id", None)
        if direct_tg_id is not None and int(direct_tg_id) == int(actor_tg_user_id):
            return True
        player_id = getattr(signup, "player_id", None)
        if not player_id:
            return False
        player = await self.repo.get_community_player_by_id(
            community_id=community_id,
            player_id=player_id,
        )
        return (
            player is not None
            and getattr(player, "telegram_id", None) is not None
            and int(player.telegram_id) == int(actor_tg_user_id)
        )

    async def _resolve_open_main_limit(self, game: Any, preset: dict[str, Any] | None) -> int:
        player_limit = parse_int_or_default(
            preset.get("default_player_limit") if preset else None,
            _DEFAULT_PLAYER_LIMIT,
        )
        settings = dict((preset.get("settings") if preset else None) or {})
        override = getattr(game, "settings_override", None)
        if isinstance(override, dict):
            settings.update(override)
        wildcard_slots = parse_int_or_default(settings.get("wildcard_slots"), 0)
        effective_wildcard = min(max(0, wildcard_slots), max(0, player_limit - 1))
        return max(0, player_limit - effective_wildcard)

    async def mark_signup_paid(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> dict[str, Any]:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")
        game, community, _ = loaded

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise NotFoundError("Запись участника не найдена")

        is_own = await self._is_own_signup(
            community_id=community.id,
            signup=signup,
            actor_tg_user_id=actor_tg_user_id,
        )
        if not is_own:
            await self._require_community_admin(
                community_id=community.id,
                actor_tg_user_id=actor_tg_user_id,
            )
        else:
            await self.communities_service.ensure_member(community.id, actor_tg_user_id)

        preset = await resolve_community_preset(
            self.session,
            community.id,
            game.preset_id,
            raise_if_missing=False,
        )
        raw_fee = preset.get("default_entry_fee") if preset else None
        entry_fee = _parse_decimal_or_default(raw_fee, _DEFAULT_ENTRY_FEE)
        amount = entry_fee.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        new_balance: Decimal | None = None
        paid_via_deposit = False

        if amount > Decimal("0.00"):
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
                deposit = (await self.session.execute(stmt)).scalar_one_or_none()
                current_balance = (
                    Decimal(str(deposit.balance))
                    if deposit is not None and deposit.balance is not None
                    else Decimal("0.00")
                )
                if current_balance >= amount:
                    new_balance = (current_balance - amount).quantize(Decimal("0.01"))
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
                        amount=float(amount),
                        txn_type=DepositTxnType.GAME_CHARGE.value,
                        game_id=game.id,
                        game_signup_id=signup_id,
                    )
                    txn_id = txn_result.get("id") if isinstance(txn_result, dict) else None
                    if txn_id is not None:
                        try:
                            async with self.session.begin_nested():
                                await self.session.execute(
                                    text("""
                                        UPDATE public.deposit_transactions
                                        SET status = :status::public.deposit_txn_status
                                        WHERE id = :txn_id
                                    """),
                                    {
                                        "txn_id": uuid.UUID(str(txn_id)),
                                        "status": DepositTxnStatus.APPROVED.value,
                                    },
                                )
                        except Exception:
                            logger.debug(
                                "Не удалось обновить статус депозитной транзакции %s",
                                txn_id,
                                exc_info=True,
                            )
                    paid_via_deposit = True

        await self.repo.update_payment_status(
            game.id,
            signup_id,
            PaymentStatus.APPROVED.value,
            clear_due_at=True,
        )

        pending_payment_status = getattr(SignupStatus, "PENDING_PAYMENT", None)
        promoted_status: str | None = None
        if pending_payment_status is not None and signup.signup_status == pending_payment_status.value:
            open_main_limit = await self._resolve_open_main_limit(game, preset)
            confirmed_count = await self.repo.count_confirmed_signups(game.id)
            promoted_status = (
                SignupStatus.CONFIRMED.value
                if confirmed_count < open_main_limit
                else SignupStatus.RESERVE.value
            )
            await self.repo.update_signup_status(
                game.id,
                signup_id,
                promoted_status,
                promoted_at=datetime.now(timezone.utc)
                if promoted_status == SignupStatus.CONFIRMED.value
                else None,
                clear_payment_due_at=True,
            )

        try:
            async with self.session.begin_nested():
                await self.session.execute(
                    text("""
                        UPDATE public.game_signups
                        SET paid_via_deposit = :paid_via_deposit
                        WHERE id = :signup_id AND game_id = :game_id
                    """),
                    {
                        "paid_via_deposit": paid_via_deposit,
                        "signup_id": signup_id,
                        "game_id": game.id,
                    },
                )
        except Exception:
            logger.debug(
                "Колонка paid_via_deposit отсутствует в public.game_signups, пропускаем",
                exc_info=True,
            )
        await self.session.commit()

        payload: dict[str, Any] = {
            "signup_id": str(signup_id),
            "payment_status": PaymentStatus.APPROVED.value,
            "paid_via_deposit": paid_via_deposit,
        }
        if promoted_status is not None:
            payload["signup_status"] = promoted_status
        if new_balance is not None:
            payload["new_balance"] = float(new_balance)
        return payload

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
        raw_fee = preset.get("default_entry_fee") if preset else None
        entry_fee = _parse_decimal_or_default(raw_fee, _DEFAULT_ENTRY_FEE)
        amount = entry_fee.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if amount <= Decimal("0.00"):
            raise ConflictError("Сумма взноса для возврата отсутствует")

        finance_service = FinanceService(self.session, bot=self.bot)
        now_utc = datetime.now(timezone.utc)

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
            current_balance = (
                Decimal(str(deposit.balance))
                if deposit is not None and deposit.balance is not None
                else Decimal("0.00")
            )
            new_balance = (current_balance + amount).quantize(Decimal("0.01"))

            if deposit:
                deposit.balance = new_balance
                deposit.updated_at = now_utc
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
                amount=float(amount),
                txn_type=DepositTxnType.REFUND_DEPOSIT.value,
                game_id=game.id,
                game_signup_id=signup_id,
            )
            txn_id = txn_result.get("id") if isinstance(txn_result, dict) else None
            if txn_id is not None:
                try:
                    async with self.session.begin_nested():
                        await self.session.execute(
                            text("""
                                UPDATE public.deposit_transactions
                                SET status = :status::public.deposit_txn_status
                                WHERE id = :txn_id
                            """),
                            {
                                "txn_id": uuid.UUID(str(txn_id)),
                                "status": DepositTxnStatus.APPROVED.value,
                            },
                        )
                except Exception:
                    logger.debug(
                        "Не удалось обновить статус депозитной транзакции %s",
                        txn_id,
                        exc_info=True,
                    )

        try:
            async with self.session.begin_nested():
                await self.session.execute(
                    text("""
                        UPDATE public.game_signups
                        SET
                            payment_status = :refunded::public.payment_status,
                            payment_due_at = NULL,
                            refund_resolution = :resolution::public.refund_resolution_type,
                            refund_resolved_at = :resolved_at
                        WHERE id = :signup_id AND game_id = :game_id
                    """),
                    {
                        "signup_id": signup_id,
                        "game_id": game.id,
                        "refunded": PaymentStatus.REFUNDED.value,
                        "resolution": RefundResolutionType.DEPOSIT.value,
                        "resolved_at": now_utc,
                    },
                )
        except Exception:
            logger.debug(
                "Колонка refund_resolution или статус refunded недоступны, обновляем статус через репозиторий",
                exc_info=True,
            )
            await self.repo.update_payment_status(
                game.id,
                signup_id,
                PaymentStatus.UNPAID.value,
                clear_due_at=True,
            )
        await self.session.commit()

        return {
            "new_balance": float(new_balance),
            "transaction": txn_result,
            "refunded_amount": float(amount),
        }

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
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise NotFoundError("Запись участника не найдена")

        normalized_status = str(payment_status or "").strip().lower()
        if normalized_status not in _ALLOWED_PAYMENT_STATUSES:
            raise ConflictError("Неизвестный статус оплаты")

        is_own = await self._is_own_signup(
            community_id=community.id,
            signup=signup,
            actor_tg_user_id=actor_tg_user_id,
        )
        if (
            is_own
            and normalized_status not in _ADMIN_ONLY_PAYMENT_STATUSES
            and normalized_status
            in {
                PaymentStatus.PENDING.value,
                PaymentStatus.APPROVED.value,
                PaymentStatus.REJECTED.value,
            }
        ):
            await self.communities_service.ensure_member(community.id, actor_tg_user_id)
        else:
            await self._require_community_admin(
                community_id=community.id,
                actor_tg_user_id=actor_tg_user_id,
            )

        waived_value = getattr(PaymentStatus, "WAIVED", None)
        should_clear_due = clear_due_at or (
            waived_value is not None and normalized_status == waived_value.value
        )

        await self.repo.update_payment_status(
            game.id,
            signup_id,
            normalized_status,
            payment_due_at=payment_due_at,
            clear_due_at=should_clear_due,
        )
        await self.session.commit()
