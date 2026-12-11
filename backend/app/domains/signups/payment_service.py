from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any
import uuid
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.finance.models import PlayerGroupDeposits
from backend.app.domains.finance.service import FinanceService
from backend.app.domains.games.models import PaymentStatus
from backend.app.domains.games.presets import resolve_community_preset
from backend.app.domains.signups.repository import SignupsRepository

_DEFAULT_ENTRY_FEE = Decimal("0.00")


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

    async def mark_signup_paid(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> dict[str, Any]:
        await self.change_payment_status(
            game_id=game_id,
            signup_id=signup_id,
            payment_status=PaymentStatus.APPROVED.value,
            actor_tg_user_id=actor_tg_user_id,
        )
        return {
            "signup_id": str(signup_id),
            "payment_status": PaymentStatus.APPROVED.value,
        }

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

    async def change_payment_status(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        payment_status: str,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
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

        is_own = await self._is_own_signup(
            community_id=community.id,
            signup=signup,
            actor_tg_user_id=actor_tg_user_id,
        )
        if is_own and payment_status in {
            PaymentStatus.PENDING.value,
            PaymentStatus.APPROVED.value,
            PaymentStatus.REJECTED.value,
        }:
            await self.communities_service.ensure_member(community.id, actor_tg_user_id)
        else:
            await self._require_community_admin(
                community_id=community.id,
                actor_tg_user_id=actor_tg_user_id,
            )

        await self.repo.update_payment_status(game.id, signup_id, payment_status)
        await self.session.commit()
