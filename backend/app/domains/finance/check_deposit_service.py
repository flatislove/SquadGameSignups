from __future__ import annotations

from datetime import datetime
from decimal import Decimal
import hashlib
import logging
from typing import TYPE_CHECKING, Any
import uuid

import sqlalchemy as sa
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import to_receipt_tz, utc_now
from backend.app.domains.finance.models import DepositTransactions, PaymentReceipt, ReceiptStatus
from backend.app.domains.finance.receipt_extractor import (
    extract_text_with_pdf_ocr_fallback,
    validate_upload_payload,
)
from backend.app.domains.finance.receipt_parser import (
    extract_receipt_number,
    normalize_filename,
    parse_amount,
    parse_paid_at,
    to_decimal_amount,
    to_utc_datetime,
)
from backend.app.domains.finance.repository import FinanceRepository

if TYPE_CHECKING:
    from backend.app.domains.communities.service import CommunitiesService
    from backend.app.domains.games.service import GamesService

logger = logging.getLogger(__name__)

AMOUNT_TOLERANCE = Decimal("0.01")


class CheckDepositService:
    def __init__(
        self,
        *,
        session: AsyncSession,
        repo: FinanceRepository,
        communities_service: CommunitiesService,
        games_service_getter,
    ) -> None:
        self.session = session
        self.repo = repo
        self.communities_service = communities_service
        self._get_games_service = games_service_getter

    async def _resolve_user_id_for_player(
        self,
        *,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        actor_tg_user_id: int,
    ) -> uuid.UUID | None:
        row = (
            await self.session.execute(
                sa.text("""
                    SELECT p.user_id, u.id AS user_by_tg_id
                    FROM public.players p
                    LEFT JOIN public.users u ON u.telegram_id = :tg_user_id
                    WHERE p.id = :player_id AND p.community_id = :community_id
                    LIMIT 1
                """),
                {
                    "player_id": player_id,
                    "community_id": community_id,
                    "tg_user_id": int(actor_tg_user_id),
                },
            )
        ).mappings().first()
        if row is None:
            return None
        return row.get("user_id") or row.get("user_by_tg_id")

    async def _resolve_expected_game_amount(self, game_id: uuid.UUID | None) -> Decimal | None:
        if game_id is None:
            return None
        games_service: GamesService = self._get_games_service()
        game = await games_service.get_game_or_404(game_id)
        for attr in ("entry_fee", "price", "fee", "cost"):
            parsed = to_decimal_amount(getattr(game, attr, None))
            if parsed is not None:
                return parsed
        return None

    async def _resolve_announcement_published_at(
        self, game_id: uuid.UUID | None
    ) -> datetime | None:
        if game_id is None:
            return None

        announcements_tbl = sa.table(
            "announcements",
            sa.column("game_id"),
            sa.column("status"),
            sa.column("published_at"),
            sa.column("updated_at"),
            sa.column("created_at"),
        )
        stmt = (
            select(sa.func.to_jsonb(announcements_tbl).label("row_json"))
            .select_from(announcements_tbl)
            .where(announcements_tbl.c.game_id == game_id)
            .order_by(announcements_tbl.c.created_at.desc())
            .limit(1)
        )
        try:
            res = await self.session.execute(stmt)
            row = res.mappings().first()
        except Exception as exc:
            logger.debug("Could not query announcements for game_id=%s: %s", game_id, exc)
            row = None

        if row and isinstance(row.get("row_json"), dict):
            ann = row["row_json"]
            status_val = str(ann.get("status") or "").strip().lower()
            for field in ("published_at", "updated_at", "created_at"):
                if field == "updated_at" and status_val and status_val != "published":
                    continue
                dt = to_utc_datetime(ann.get(field))
                if dt is not None:
                    return dt

        games_service: GamesService = self._get_games_service()
        game = await games_service.get_game_or_404(game_id)
        return to_utc_datetime(getattr(game, "publish_at", None))

    async def _find_global_duplicate_receipt(self, receipt_number: str) -> dict[str, Any] | None:
        clean_number = (receipt_number or "").strip()
        if not clean_number:
            return None

        stmt = (
            select(DepositTransactions)
            .where(DepositTransactions.receipt_number == clean_number)
            .order_by(DepositTransactions.created_at.desc(), DepositTransactions.id.desc())
            .limit(1)
        )
        result = await self.session.execute(stmt)
        row = result.scalar_one_or_none()
        if row is None:
            return None
        return {
            "id": str(row.id),
            "amount": float(row.amount),
            "txn_type": row.txn_type.value if hasattr(row.txn_type, "value") else str(row.txn_type),
            "paid_at": row.paid_at.isoformat() if row.paid_at else None,
        }

    async def _insert_payment_receipt(
        self,
        *,
        community_id: uuid.UUID,
        game_id: uuid.UUID | None,
        user_id: uuid.UUID | None,
        receipt_number: str | None,
        file_name: str,
        content_type: str,
        file_size_bytes: int,
        file_sha256: str,
        amount: Decimal | None,
        extracted_text: str | None,
        status: ReceiptStatus,
        rejection_reason: str | None,
        receipt_local_time: datetime | None,
    ) -> uuid.UUID | None:
        if user_id is None:
            return None

        receipt_id = uuid.uuid4()
        stmt = sa.text("""
            INSERT INTO public.payment_receipts (
                id,
                community_id,
                game_id,
                user_id,
                receipt_number,
                file_name,
                content_type,
                file_size_bytes,
                file_sha256,
                amount,
                extracted_text,
                status,
                rejection_reason,
                receipt_local_time
            )
            VALUES (
                :id,
                :community_id,
                :game_id,
                :user_id,
                :receipt_number,
                :file_name,
                :content_type,
                :file_size_bytes,
                :file_sha256,
                :amount,
                :extracted_text,
                CAST(:status AS public.receipt_status),
                :rejection_reason,
                :receipt_local_time
            )
            ON CONFLICT DO NOTHING
            RETURNING id
        """)
        row = (
            await self.session.execute(
                stmt,
                {
                    "id": receipt_id,
                    "community_id": community_id,
                    "game_id": game_id,
                    "user_id": user_id,
                    "receipt_number": receipt_number,
                    "file_name": file_name,
                    "content_type": content_type,
                    "file_size_bytes": int(file_size_bytes),
                    "file_sha256": file_sha256,
                    "amount": amount,
                    "extracted_text": extracted_text or None,
                    "status": status.value,
                    "rejection_reason": rejection_reason,
                    "receipt_local_time": receipt_local_time,
                },
            )
        ).first()
        if row is not None:
            return uuid.UUID(str(row[0]))

        existing = (
            await self.session.execute(
                sa.select(PaymentReceipt.id)
                .where(
                    PaymentReceipt.community_id == community_id,
                    sa.or_(
                        PaymentReceipt.receipt_number == receipt_number
                        if receipt_number
                        else sa.false(),
                        sa.and_(
                            PaymentReceipt.game_id == game_id,
                            PaymentReceipt.file_sha256 == file_sha256,
                        )
                        if game_id is not None
                        else sa.false(),
                    ),
                )
                .limit(1)
            )
        ).first()
        return uuid.UUID(str(existing[0])) if existing is not None else None

    async def process(
        self,
        *,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        game_id: uuid.UUID | None = None,
        receipt_file_bytes: bytes,
        receipt_file_name: str,
        receipt_content_type: str,
        actor_tg_user_id: int,
    ) -> dict:
        await self.communities_service.get_community_or_404(community_id)
        await self.communities_service.ensure_member(community_id, actor_tg_user_id)

        normalized_ct, file_size = validate_upload_payload(
            raw_bytes=receipt_file_bytes,
            content_type=receipt_content_type,
        )

        safe_file_name = normalize_filename(receipt_file_name)
        file_sha256 = hashlib.sha256(receipt_file_bytes).hexdigest()
        receipt_local_time = to_receipt_tz(utc_now())
        user_id = await self._resolve_user_id_for_player(
            community_id=community_id,
            player_id=player_id,
            actor_tg_user_id=actor_tg_user_id,
        )

        extracted_text, ocr_warning, ocr_amount, ocr_number = (
            await extract_text_with_pdf_ocr_fallback(
                raw_bytes=receipt_file_bytes,
                file_name=safe_file_name,
                content_type=normalized_ct,
            )
        )

        parsed_amount = to_decimal_amount(parse_amount(extracted_text))
        if parsed_amount is None and ocr_amount is not None:
            parsed_amount = to_decimal_amount(ocr_amount)

        receipt_number = (
            ocr_number.strip()
            if isinstance(ocr_number, str) and ocr_number.strip()
            else extract_receipt_number(extracted_text)
        )
        clean_receipt_number = receipt_number.strip() if receipt_number else None
        paid_at = parse_paid_at(extracted_text)

        published_at = await self._resolve_announcement_published_at(game_id)
        paid_at_utc = to_utc_datetime(paid_at)
        date_warning: str | None = None
        if published_at is not None and paid_at_utc is not None and paid_at_utc < published_at:
            date_warning = "Дата чека раньше публикации анонса игры"

        if parsed_amount is None and not clean_receipt_number:
            reason = (
                ocr_warning
                if (not extracted_text and ocr_warning)
                else "Не удалось распознать сумму и номер чека."
            )
            return {
                "success": False,
                "payment_status": "pending",
                "duplicate": False,
                "extracted_amount": None,
                "receipt_number": None,
                "raw_text": extracted_text,
                "ocr_warning": ocr_warning,
                "reason": reason,
                "message": reason,
            }

        if parsed_amount is None:
            reason = (
                ocr_warning
                if (not extracted_text and ocr_warning)
                else "Не удалось распознать сумму в чеке."
            )
            return {
                "success": False,
                "payment_status": "pending",
                "duplicate": False,
                "extracted_amount": None,
                "receipt_number": clean_receipt_number,
                "raw_text": extracted_text,
                "ocr_warning": ocr_warning,
                "reason": reason,
                "message": reason,
            }

        expected_amount = await self._resolve_expected_game_amount(game_id)
        if expected_amount is not None and abs(parsed_amount - expected_amount) > AMOUNT_TOLERANCE:
            reason = (
                f"Сумма в чеке ({parsed_amount:.2f}) не совпадает со стоимостью игры ({expected_amount:.2f})"
            )
            return {
                "success": False,
                "payment_status": "rejected",
                "duplicate": False,
                "extracted_amount": float(parsed_amount),
                "expected_amount": float(expected_amount),
                "receipt_number": clean_receipt_number,
                "raw_text": extracted_text,
                "ocr_warning": ocr_warning,
                "reason": reason,
                "message": reason,
            }

        if not clean_receipt_number:
            reason = (
                ocr_warning
                if (not extracted_text and ocr_warning)
                else "Не удалось распознать номер чека."
            )
            return {
                "success": False,
                "payment_status": "pending",
                "duplicate": False,
                "extracted_amount": float(parsed_amount),
                "receipt_number": None,
                "raw_text": extracted_text,
                "ocr_warning": ocr_warning,
                "reason": reason,
                "message": reason,
            }

        duplicate_hit = False
        existing_dup: dict[str, Any] | None = None
        current_balance = Decimal("0.00")
        txn_result: dict[str, Any] | None = None
        receipt_id: uuid.UUID | None = None

        try:
            async with self.session.begin_nested():
                duplicate = await self._find_global_duplicate_receipt(clean_receipt_number)
                if duplicate is not None:
                    duplicate_hit = True
                    existing_dup = duplicate
                else:
                    current_balance = to_decimal_amount(
                        await self.repo.get_player_group_deposits(community_id, player_id)
                    ) or Decimal("0.00")

                    receipt_id = await self._insert_payment_receipt(
                        community_id=community_id,
                        game_id=game_id,
                        user_id=user_id,
                        receipt_number=clean_receipt_number,
                        file_name=safe_file_name,
                        content_type=normalized_ct,
                        file_size_bytes=file_size,
                        file_sha256=file_sha256,
                        amount=parsed_amount,
                        extracted_text=extracted_text,
                        status=ReceiptStatus.PENDING,
                        rejection_reason=None,
                        receipt_local_time=receipt_local_time,
                    )

                    notes_val = date_warning or ""
                    txn_result = await self.repo.create_deposit_transaction(
                        community_id=community_id,
                        player_id=player_id,
                        amount=float(parsed_amount),
                        txn_type="deposit",
                        game_id=game_id,
                        receipt_number=clean_receipt_number,
                        paid_at=paid_at,
                        notes=notes_val,
                    )
                    txn_id_raw = (
                        txn_result.get("id")
                        if isinstance(txn_result, dict)
                        else getattr(txn_result, "id", None)
                    )
                    if txn_id_raw is not None:
                        await self.session.execute(
                            sa.text("""
                                UPDATE public.deposit_transactions
                                SET
                                    status = 'pending'::public.deposit_txn_status,
                                    receipt_id = COALESCE(:receipt_id, receipt_id)
                                WHERE id = :txn_id
                            """),
                            {
                                "txn_id": uuid.UUID(str(txn_id_raw)),
                                "receipt_id": receipt_id,
                            },
                        )
        except IntegrityError as exc:
            logger.warning(
                "Duplicate receipt_number=%s globally hit IntegrityError: %s",
                clean_receipt_number,
                exc,
            )
            duplicate_hit = True
            existing_dup = await self._find_global_duplicate_receipt(clean_receipt_number)

        if duplicate_hit:
            dup_payload: dict[str, Any] = {
                "success": False,
                "payment_status": "rejected",
                "duplicate": True,
                "receipt_number": clean_receipt_number,
                "extracted_amount": float(parsed_amount),
                "raw_text": extracted_text,
                "ocr_warning": ocr_warning,
                "reason": "Чек с таким номером уже был использован ранее",
                "message": "Чек с таким номером уже был использован ранее",
            }
            if isinstance(existing_dup, dict):
                dup_payload["existing_transaction"] = {
                    "id": str(existing_dup.get("id", "")),
                    "amount": float(existing_dup.get("amount") or 0.0),
                    "txn_type": existing_dup.get("txn_type"),
                    "paid_at": existing_dup.get("paid_at"),
                }
            return dup_payload

        await self.session.commit()

        txn_dict = txn_result if isinstance(txn_result, dict) else {}
        response_payload: dict[str, Any] = {
            "success": True,
            "payment_status": "pending",
            "duplicate": False,
            "balance_updated": False,
            "new_balance": float(current_balance),
            "receipt_id": str(receipt_id) if receipt_id else None,
            "transaction": {
                "id": str(txn_dict.get("id", "")),
                "txn_type": txn_dict.get("txn_type", "deposit"),
                "amount": float(txn_dict.get("amount") or parsed_amount),
                "game_id": str(game_id) if game_id else txn_dict.get("game_id"),
                "receipt_id": str(receipt_id) if receipt_id else None,
                "receipt_number": txn_dict.get("receipt_number", clean_receipt_number),
                "paid_at": txn_dict.get(
                    "paid_at", paid_at.isoformat() if paid_at else None
                ),
                "created_at": txn_dict.get("created_at"),
            },
            "receipt_number": clean_receipt_number,
            "extracted_amount": float(parsed_amount),
            "raw_text": extracted_text,
            "ocr_warning": ocr_warning,
        }
        if date_warning:
            response_payload["warning"] = date_warning
        return response_payload
