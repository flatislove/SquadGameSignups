from __future__ import annotations

import hashlib
import logging
from typing import TYPE_CHECKING, Any
import uuid

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError
from backend.app.core.time import to_receipt_tz, utc_now
from backend.app.domains.auth.service import AuthService
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.finance.check_deposit_service import CheckDepositService
from backend.app.domains.finance.models import PaymentReceipt, ReceiptStatus
from backend.app.domains.finance.receipt_extractor import (
    MAX_RECEIPT_FILE_BYTES,
    extract_text_with_pdf_ocr_fallback,
    validate_upload_payload,
)
from backend.app.domains.finance.receipt_parser import (
    match_recipient,
    normalize_filename,
    parse_amount,
)
from backend.app.domains.finance.repository import FinanceRepository

if TYPE_CHECKING:
    from backend.app.domains.games.service import GamesService

logger = logging.getLogger(__name__)

PG_PAYMENT_STATUS = postgresql.ENUM(
    "unpaid",
    "pending",
    "approved",
    "rejected",
    name="payment_status",
    schema="public",
    create_type=False,
)


class FinanceService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = FinanceRepository(session)
        self._games_service: GamesService | None = None
        self.communities_service = CommunitiesService(session, bot=bot)
        self.auth_service = AuthService(session)
        self._check_deposit_service = CheckDepositService(
            session=session,
            repo=self.repo,
            communities_service=self.communities_service,
            games_service_getter=lambda: self.games_service,
        )

    @property
    def games_service(self) -> GamesService:
        if self._games_service is None:
            from backend.app.domains.games.service import GamesService

            self._games_service = GamesService(self.session, bot=self.bot)
        return self._games_service

    async def _mark_game_signup_approved(
        self,
        *,
        game_id: uuid.UUID | None,
        player_id: uuid.UUID,
        game_signup_id: uuid.UUID | None = None,
    ) -> None:
        if game_id is None and game_signup_id is None:
            return

        signups_tbl = sa.table(
            "game_signups",
            sa.column("id"),
            sa.column("game_id"),
            sa.column("player_id"),
            sa.column("signup_status"),
            sa.column("payment_status"),
            sa.column("updated_at"),
        )

        conditions = [sa.cast(signups_tbl.c.signup_status, sa.String) != "cancelled"]
        if game_signup_id is not None:
            conditions.append(signups_tbl.c.id == game_signup_id)
        else:
            conditions.append(signups_tbl.c.game_id == game_id)
            conditions.append(signups_tbl.c.player_id == player_id)

        stmt = (
            sa.update(signups_tbl)
            .where(*conditions)
            .values(
                payment_status=sa.bindparam("payment_status", "approved", type_=PG_PAYMENT_STATUS),
                updated_at=sa.func.timezone("utc", sa.func.now()),
            )
        )
        await self.session.execute(stmt)
        await self.session.commit()

    async def upload_receipt(
        self,
        *,
        game_id: uuid.UUID,
        tg_user_id: int,
        file_name: str,
        content_type: str,
        raw_bytes: bytes,
    ) -> PaymentReceipt:
        game = await self.games_service.get_game_or_404(game_id)
        community = await self.communities_service.get_community_or_404(game.community_id)
        await self.communities_service.ensure_member(game.community_id, tg_user_id)
        user = await self.auth_service.get_or_create_by_tg_user_id(tg_user_id)

        normalized_ct, file_size = validate_upload_payload(
            raw_bytes=raw_bytes,
            content_type=content_type,
        )

        safe_file_name = normalize_filename(file_name)
        file_sha256 = hashlib.sha256(raw_bytes).hexdigest()
        existing = await self.repo.get_by_game_and_sha256(game_id, file_sha256)
        if existing is not None:
            return existing

        community_recipient = getattr(community, "default_recipient", None)
        expected_recipient = (
            game.payment_recipient.strip()
            if getattr(game, "payment_recipient", None) and game.payment_recipient.strip()
            else (
                community_recipient.strip()
                if isinstance(community_recipient, str) and community_recipient.strip()
                else None
            )
        )

        extracted_text, _, ocr_amount, _ = await extract_text_with_pdf_ocr_fallback(
            raw_bytes=raw_bytes,
            file_name=safe_file_name,
            content_type=normalized_ct,
        )

        detected_recipient, recipient_ok = match_recipient(
            extracted_text,
            expected_recipient,
        )
        parsed_amount = parse_amount(extracted_text)
        if parsed_amount is None and ocr_amount is not None:
            parsed_amount = round(float(ocr_amount), 2)
        amount = parsed_amount

        if recipient_ok:
            status_val = ReceiptStatus.VERIFIED
            rejection_reason = None
        elif not extracted_text:
            status_val = ReceiptStatus.PENDING
            rejection_reason = None
        else:
            status_val = ReceiptStatus.REJECTED
            rejection_reason = "Recipient mismatch in receipt"

        try:
            async with self.session.begin_nested():
                receipt = await self.repo.create_receipt(
                    game_id=game_id,
                    user_id=user.id,
                    file_name=safe_file_name,
                    content_type=normalized_ct,
                    file_size_bytes=file_size,
                    file_sha256=file_sha256,
                    expected_recipient=expected_recipient,
                    detected_recipient=detected_recipient,
                    amount=amount,
                    extracted_text=extracted_text or None,
                    status=status_val,
                    rejection_reason=rejection_reason,
                    receipt_local_time=to_receipt_tz(utc_now()),
                )
        except IntegrityError:
            logger.debug(
                "Duplicate receipt sha256=%s for game_id=%s hit unique constraint; reloading",
                file_sha256,
                game_id,
            )
            existing_after_race = await self.repo.get_by_game_and_sha256(
                game_id, file_sha256
            )
            if existing_after_race is not None:
                return existing_after_race
            raise

        await self.session.commit()
        await self.session.refresh(receipt)
        return receipt

    async def list_game_receipts(
        self,
        game_id: uuid.UUID,
        tg_user_id: int,
    ) -> list[PaymentReceipt]:
        game = await self.games_service.get_game_or_404(game_id)
        await self.communities_service.ensure_member(game.community_id, tg_user_id)
        return await self.repo.list_by_game(game_id)

    async def get_player_balance(
        self,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
    ) -> float:
        return float(
            await self.repo.get_player_group_deposits(community_id, player_id) or 0.0
        )

    async def list_player_transactions(
        self,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
    ) -> list[dict]:
        return await self.repo.list_player_deposit_transactions(community_id, player_id)

    async def player_deposit(
        self,
        *,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        amount: float,
        actor_tg_user_id: int | None = None,
    ) -> dict:
        if amount <= 0:
            raise AppError(
                "INVALID_AMOUNT",
                "Deposit amount must be positive",
                status_code=400,
            )

        async with self.session.begin_nested():
            current_balance = float(
                await self.repo.get_player_group_deposits(community_id, player_id) or 0.0
            )
            new_balance = round(current_balance + amount, 2)
            if hasattr(self.repo, "set_player_group_deposit"):
                await self.repo.set_player_group_deposit(
                    community_id=community_id,
                    player_id=player_id,
                    balance=new_balance,
                )

            txn_result = await self.repo.create_deposit_transaction(
                community_id=community_id,
                player_id=player_id,
                amount=amount,
                txn_type="deposit",
            )

        await self.session.commit()
        return {
            "new_balance": new_balance,
            "transaction": txn_result,
        }

    async def game_charge(
        self,
        *,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        amount: float,
        game_id: uuid.UUID,
        signup_id: uuid.UUID | None = None,
        actor_tg_user_id: int | None = None,
    ) -> dict:
        if amount <= 0:
            raise AppError(
                "INVALID_AMOUNT",
                "Game charge amount must be positive",
                status_code=400,
            )

        async with self.session.begin_nested():
            current_balance = float(
                await self.repo.get_player_group_deposits(community_id, player_id) or 0.0
            )
            if current_balance < amount:
                raise AppError(
                    "INSUFFICIENT_FUNDS",
                    f"Insufficient balance: {current_balance:.2f} < {amount:.2f}",
                    status_code=400,
                )

            new_balance = round(current_balance - amount, 2)
            if hasattr(self.repo, "set_player_group_deposit"):
                await self.repo.set_player_group_deposit(
                    community_id=community_id,
                    player_id=player_id,
                    balance=new_balance,
                )

            txn_result = await self.repo.create_deposit_transaction(
                community_id=community_id,
                player_id=player_id,
                amount=amount,
                txn_type="game_charge",
                game_id=game_id,
                game_signup_id=signup_id,
            )

        await self.session.commit()
        return {
            "new_balance": new_balance,
            "transaction": txn_result,
        }

    async def process_check_deposit(
        self,
        *,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        game_id: uuid.UUID | None = None,
        game_signup_id: uuid.UUID | None = None,
        receipt_file_bytes: bytes,
        receipt_file_name: str,
        receipt_content_type: str,
        actor_tg_user_id: int,
    ) -> dict:
        result = await self._check_deposit_service.process(
            community_id=community_id,
            player_id=player_id,
            game_id=game_id,
            receipt_file_bytes=receipt_file_bytes,
            receipt_file_name=receipt_file_name,
            receipt_content_type=receipt_content_type,
            actor_tg_user_id=actor_tg_user_id,
        )
        if isinstance(result, dict) and str(result.get("payment_status") or "").lower() == "approved":
            await self._mark_game_signup_approved(
                game_id=game_id,
                player_id=player_id,
                game_signup_id=game_signup_id,
            )
        return result
