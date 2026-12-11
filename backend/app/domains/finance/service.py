from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import io
import logging
import re
from typing import Any
import uuid
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.errors import PdfReadError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.errors import AppError
from backend.app.core.time import to_receipt_tz, utc_now
from backend.app.domains.auth.service import AuthService
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.finance.models import (
    DepositTransactions,
    PaymentReceipt,
    PlayerGroupDeposits,
    ReceiptStatus,
)
from backend.app.domains.finance.repository import FinanceRepository
from backend.app.domains.games.service import GamesService

logger = logging.getLogger(__name__)

MAX_RECEIPT_FILE_BYTES = 10 * 1024 * 1024
ALLOWED_CONTENT_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
}

AMOUNT_PATTERN = re.compile(
    r"(?<!\d)(\d{2,7}(?:[.,]\d{1,2})?)\s*(?:₸|kzt|тг|тенге)?",
    re.IGNORECASE,
)
RECEIPT_NUMBER_PATTERNS = [
    re.compile(r"(?:чек|receipt|квитанц\w*|№|no\.?|#)\s*[:№#-]?\s*([A-Za-z0-9-]{4,20})", re.IGNORECASE),
]
DATE_TIME_PATTERNS = [
    re.compile(r"\b(\d{2}[./-]\d{2}[./-]\d{4})\s+(\d{2}:\d{2}(?::\d{2})?)\b"),
    re.compile(r"\b(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2}(?::\d{2})?)\b"),
]


def _normalize_filename(file_name: str | None) -> str:
    if not file_name:
        return "receipt"
    base_name = file_name.replace("\\", "/").split("/")[-1].strip()
    cleaned = " ".join(base_name.split())
    return cleaned[:255] if cleaned else "receipt"


def _resolve_receipt_tz():
    tz_name = getattr(settings, "receipt_timezone", None)
    if isinstance(tz_name, str) and tz_name.strip():
        try:
            return ZoneInfo(tz_name.strip())
        except ZoneInfoNotFoundError:
            logger.warning("Unknown RECEIPT_TIMEZONE=%s, falling back to to_receipt_tz", tz_name)
    return None


class FinanceService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = FinanceRepository(session)
        self.games_service = GamesService(session, bot=bot)
        self.communities_service = CommunitiesService(session, bot=bot)
        self.auth_service = AuthService(session)

    async def _extract_pdf_text(self, raw_bytes: bytes) -> str:
        try:
            reader = PdfReader(io.BytesIO(raw_bytes))
            pages_text = [(page.extract_text() or "").strip() for page in reader.pages]
            return "\n".join(t for t in pages_text if t)
        except (PdfReadError, ValueError, OSError) as exc:
            logger.warning("Failed to parse PDF receipt: %s", exc)
            return ""

    async def _ocr_image(self, raw_bytes: bytes, content_type: str) -> str:
        if not settings.ocr_space_api_key:
            return ""

        try:
            with Image.open(io.BytesIO(raw_bytes)) as img:
                img.verify()
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            logger.warning("Invalid image bytes for OCR: %s", exc)
            raise AppError(
                "INVALID_IMAGE",
                "Uploaded image file is corrupted or invalid",
                status_code=422,
            ) from exc

        ext = "jpg"
        if content_type == "image/png":
            ext = "png"
        elif content_type == "image/webp":
            ext = "webp"

        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                response = await client.post(
                    "https://api.ocr.space/parse/image",
                    data={
                        "apikey": settings.ocr_space_api_key,
                        "language": "rus",
                        "isOverlayRequired": "false",
                    },
                    files={"file": (f"receipt.{ext}", raw_bytes, content_type)},
                )
                response.raise_for_status()
                payload = response.json()
        except httpx.HTTPError as exc:
            logger.warning("OCR request failed: %s", exc, exc_info=True)
            return ""

        if not isinstance(payload, dict) or payload.get("IsErroredOnProcessing"):
            return ""

        parsed_results = payload.get("ParsedResults") or []
        if not parsed_results or not isinstance(parsed_results[0], dict):
            return ""
        return str(parsed_results[0].get("ParsedText") or "").strip()

    @staticmethod
    def _parse_amount(text_blob: str) -> float | None:
        if not text_blob:
            return None
        matches = AMOUNT_PATTERN.findall(text_blob)
        candidates: list[float] = []
        for raw_num in matches:
            normalized = raw_num.replace(",", ".")
            try:
                val = float(normalized)
            except ValueError:
                continue
            if 50.0 <= val <= 5_000_000.0:
                candidates.append(round(val, 2))
        return max(candidates) if candidates else None

    @staticmethod
    def _extract_receipt_number(text_blob: str) -> str | None:
        if not text_blob:
            return None
        for pattern in RECEIPT_NUMBER_PATTERNS:
            match = pattern.search(text_blob)
            if match:
                return match.group(1).strip()
        return None

    @staticmethod
    def _parse_paid_at(text_blob: str) -> datetime | None:
        if not text_blob:
            return None
        custom_tz = _resolve_receipt_tz()
        for pattern in DATE_TIME_PATTERNS:
            match = pattern.search(text_blob)
            if not match:
                continue
            date_part, time_part = match.group(1), match.group(2)
            for fmt in (
                "%d.%m.%Y %H:%M:%S",
                "%d.%m.%Y %H:%M",
                "%d/%m/%Y %H:%M:%S",
                "%d/%m/%Y %H:%M",
                "%d-%m-%Y %H:%M:%S",
                "%d-%m-%Y %H:%M",
                "%Y-%m-%d %H:%M:%S",
                "%Y-%m-%d %H:%M",
            ):
                try:
                    naive_dt = datetime.strptime(f"{date_part} {time_part}", fmt)
                except ValueError:
                    continue
                if custom_tz is not None:
                    return naive_dt.replace(tzinfo=custom_tz).astimezone(timezone.utc)
                return to_receipt_tz(naive_dt.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)
        return None

    @staticmethod
    def _match_recipient(
        text_blob: str,
        expected_recipient: str | None,
    ) -> tuple[str | None, bool]:
        if not expected_recipient:
            return None, True

        normalized_text = " ".join(text_blob.lower().split())
        tokens = [
            tok.lower()
            for tok in re.findall(r"[а-яА-ЯёЁa-zA-Z0-9]{3,}", expected_recipient)
        ]
        if not tokens:
            return expected_recipient, True

        matched = any(tok in normalized_text for tok in tokens)
        detected = expected_recipient if matched else None
        return detected, matched

    async def _get_or_lock_deposit(
        self,
        community_id: uuid.UUID,
        player_id: uuid.UUID,
        *,
        create_if_missing: bool,
    ) -> PlayerGroupDeposits | None:
        stmt = (
            select(PlayerGroupDeposits)
            .where(
                PlayerGroupDeposits.community_id == community_id,
                PlayerGroupDeposits.player_id == player_id,
            )
            .with_for_update()
        )
        result = await self.session.execute(stmt)
        deposit = result.scalar_one_or_none()
        if deposit is not None:
            return deposit
        if not create_if_missing:
            return None

        deposit = PlayerGroupDeposits(
            id=uuid.uuid4(),
            community_id=community_id,
            player_id=player_id,
            balance=0.0,
        )
        self.session.add(deposit)
        await self.session.flush()
        return deposit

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

        file_size = len(raw_bytes)
        if file_size == 0:
            raise AppError("EMPTY_FILE", "Uploaded receipt file is empty", status_code=422)
        if file_size > MAX_RECEIPT_FILE_BYTES:
            raise AppError(
                "FILE_TOO_LARGE",
                f"Receipt file exceeds maximum size of {MAX_RECEIPT_FILE_BYTES // (1024 * 1024)} MB",
                status_code=413,
            )

        normalized_ct = (content_type or "").lower().split(";", 1)[0].strip()
        if normalized_ct not in ALLOWED_CONTENT_TYPES:
            raise AppError(
                "UNSUPPORTED_MEDIA_TYPE",
                "Unsupported receipt file format",
                status_code=415,
            )

        safe_file_name = _normalize_filename(file_name)
        file_sha256 = hashlib.sha256(raw_bytes).hexdigest()
        existing = await self.repo.get_by_game_and_sha256(game_id, file_sha256)
        if existing is not None:
            return existing

        community_recipient = getattr(community, "default_recipient", None)
        expected_recipient = (
            game.payment_recipient.strip()
            if game.payment_recipient and game.payment_recipient.strip()
            else (
                community_recipient.strip()
                if isinstance(community_recipient, str) and community_recipient.strip()
                else None
            )
        )

        if normalized_ct == "application/pdf":
            extracted_text = await self._extract_pdf_text(raw_bytes)
        else:
            extracted_text = await self._ocr_image(raw_bytes, normalized_ct)

        detected_recipient, recipient_ok = self._match_recipient(
            extracted_text,
            expected_recipient,
        )
        amount = self._parse_amount(extracted_text)

        if recipient_ok:
            status_val = ReceiptStatus.VERIFIED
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
            existing_after_race = await self.repo.get_by_game_and_sha256(game_id, file_sha256)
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
        return await self.repo.get_player_group_deposits(community_id, player_id)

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
            deposit_row = await self._get_or_lock_deposit(
                community_id,
                player_id,
                create_if_missing=True,
            )
            assert deposit_row is not None
            new_balance = round(float(deposit_row.balance or 0.0) + amount, 2)
            deposit_row.balance = new_balance
            deposit_row.updated_at = datetime.now(timezone.utc)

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
            deposit_row = await self._get_or_lock_deposit(
                community_id,
                player_id,
                create_if_missing=False,
            )
            current_balance = float(deposit_row.balance or 0.0) if deposit_row else 0.0
            if deposit_row is None or current_balance < amount:
                raise AppError(
                    "INSUFFICIENT_FUNDS",
                    f"Insufficient balance: {current_balance:.2f} < {amount:.2f}",
                    status_code=400,
                )

            new_balance = round(current_balance - amount, 2)
            deposit_row.balance = new_balance
            deposit_row.updated_at = datetime.now(timezone.utc)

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
        receipt_file_bytes: bytes,
        receipt_file_name: str,
        receipt_content_type: str,
        actor_tg_user_id: int,
    ) -> dict:
        normalized_ct = (receipt_content_type or "").lower().split(";", 1)[0].strip()
        if normalized_ct not in ALLOWED_CONTENT_TYPES:
            raise AppError(
                "UNSUPPORTED_MEDIA_TYPE",
                "Unsupported receipt file format",
                status_code=415,
            )

        file_size = len(receipt_file_bytes)
        if file_size == 0:
            raise AppError("EMPTY_FILE", "Receipt file is empty", status_code=422)
        if file_size > MAX_RECEIPT_FILE_BYTES:
            raise AppError(
                "FILE_TOO_LARGE",
                f"Receipt file exceeds maximum size of {MAX_RECEIPT_FILE_BYTES // (1024 * 1024)} MB",
                status_code=413,
            )

        if normalized_ct == "application/pdf":
            extracted_text = await self._extract_pdf_text(receipt_file_bytes)
        else:
            extracted_text = await self._ocr_image(receipt_file_bytes, normalized_ct)

        amount = self._parse_amount(extracted_text)
        if amount is None:
            raise AppError(
                "UNRECOGNIZED_AMOUNT",
                "Could not recognize check amount. Please ensure the check has a clear amount.",
                status_code=422,
            )

        receipt_number = self._extract_receipt_number(extracted_text)
        if not receipt_number:
            raise AppError(
                "MISSING_RECEIPT_NUMBER",
                "Could not extract receipt/check number from the document. Please ensure the receipt number is visible.",
                status_code=422,
            )

        paid_at = self._parse_paid_at(extracted_text)

        async with self.session.begin_nested():
            stmt = select(DepositTransactions).where(
                DepositTransactions.community_id == community_id,
                DepositTransactions.receipt_number == receipt_number,
            )
            result = await self.session.execute(stmt)
            duplicate = result.scalar_one_or_none()
            if duplicate is not None:
                return {
                    "duplicate": True,
                    "existing_transaction": {
                        "id": str(duplicate.id),
                        "amount": float(duplicate.amount),
                        "txn_type": duplicate.txn_type,
                        "paid_at": duplicate.paid_at.isoformat() if duplicate.paid_at else None,
                    },
                    "message": "Этот чек уже был обработан ранее",
                }

            deposit_row = await self._get_or_lock_deposit(
                community_id,
                player_id,
                create_if_missing=True,
            )
            assert deposit_row is not None
            new_balance = round(float(deposit_row.balance or 0.0) + amount, 2)
            deposit_row.balance = new_balance
            deposit_row.updated_at = datetime.now(timezone.utc)

            txn_model = DepositTransactions(
                community_id=community_id,
                player_id=player_id,
                amount=amount,
                txn_type="deposit",
                receipt_number=receipt_number,
                paid_at=paid_at,
            )
            self.session.add(txn_model)
            await self.session.flush()

        await self.session.commit()

        return {
            "success": True,
            "new_balance": new_balance,
            "transaction": {
                "id": str(txn_model.id),
                "txn_type": txn_model.txn_type,
                "amount": float(txn_model.amount),
                "receipt_number": txn_model.receipt_number,
                "paid_at": txn_model.paid_at.isoformat() if txn_model.paid_at else None,
                "created_at": txn_model.created_at.isoformat() if txn_model.created_at else None,
            },
            "receipt_number": receipt_number,
            "extracted_amount": amount,
        }
