from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import io
import logging
import re
from typing import TYPE_CHECKING, Any
import uuid
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.errors import PdfReadError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.errors import AppError
from backend.app.core.time import to_receipt_tz, utc_now
from backend.app.domains.auth.service import AuthService
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.finance.models import PaymentReceipt, ReceiptStatus
from backend.app.domains.finance.receipt_ocr import _run_ocr_space
from backend.app.domains.finance.repository import FinanceRepository

if TYPE_CHECKING:
    from backend.app.domains.games.service import GamesService

logger = logging.getLogger(__name__)

MAX_RECEIPT_FILE_BYTES = 10 * 1024 * 1024
ALLOWED_CONTENT_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
}
AMOUNT_TOLERANCE = Decimal("0.01")

AMOUNT_PATTERN = re.compile(
    r"(?<!\d)(\d{1,3}(?:[\s\u00a0]\d{3})*(?:[.,]\d{1,2})?|\d{2,7}(?:[.,]\d{1,2})?)(?!\d)",
)
RECEIPT_LABEL_PATTERN = re.compile(
    r"(?:квитанц\w*|чек|receipt|ref|транзакц\w*|операц\w*)",
    re.IGNORECASE,
)
RECEIPT_NUMBER_CANDIDATE_PATTERN = re.compile(r"\b\d{10,24}\b")
RECEIPT_NUMBER_PATTERNS = [
    re.compile(
        r"(?:квитанц\w*|чек|receipt|№|no\.?|#)\s*[:º#№|-]?\s*([A-Za-z0-9-]{4,36})",
        re.IGNORECASE,
    ),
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
            logger.warning(
                "Unknown RECEIPT_TIMEZONE=%s, falling back to to_receipt_tz",
                tz_name,
            )
    return None


def _to_decimal_amount(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        cleaned = str(value).replace("\u00a0", "").replace(" ", "").replace(",", ".").strip()
        dec = Decimal(cleaned)
    except (InvalidOperation, ValueError, TypeError):
        return None
    if not dec.is_finite() or dec <= 0:
        return None
    return dec.quantize(Decimal("0.01"))


class FinanceService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = FinanceRepository(session)
        self._games_service: GamesService | None = None
        self.communities_service = CommunitiesService(session, bot=bot)
        self.auth_service = AuthService(session)

    @property
    def games_service(self) -> GamesService:
        if self._games_service is None:
            from backend.app.domains.games.service import GamesService

            self._games_service = GamesService(self.session, bot=self.bot)
        return self._games_service

    async def _extract_pdf_text(self, raw_bytes: bytes) -> str:
        try:
            reader = PdfReader(io.BytesIO(raw_bytes))
            pages_text = [(page.extract_text() or "").strip() for page in reader.pages]
            return "\n".join(t for t in pages_text if t)
        except (PdfReadError, ValueError, OSError) as exc:
            logger.warning("Failed to parse PDF receipt: %s", exc)
            return ""

    @staticmethod
    def _validate_image_bytes(raw_bytes: bytes) -> None:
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

    async def _ocr_image(
        self,
        raw_bytes: bytes,
        content_type: str,
        file_name: str = "receipt",
    ) -> tuple[str, str | None, float | None, str | None]:
        self._validate_image_bytes(raw_bytes)
        ocr_result = await _run_ocr_space(
            file_bytes=raw_bytes,
            file_name=file_name,
            content_type=content_type,
        )
        raw_text = str(ocr_result.get("raw_text") or "").strip()
        ocr_warning = ocr_result.get("ocr_warning")
        extracted_amount = ocr_result.get("extracted_amount")
        receipt_number = ocr_result.get("receipt_number")
        return (
            raw_text,
            str(ocr_warning).strip() if ocr_warning else None,
            float(extracted_amount) if isinstance(extracted_amount, (int, float)) else None,
            str(receipt_number).strip() if receipt_number else None,
        )

    async def _extract_text_with_pdf_ocr_fallback(
        self,
        *,
        raw_bytes: bytes,
        file_name: str,
        content_type: str,
    ) -> tuple[str, str | None, float | None, str | None]:
        if content_type == "application/pdf":
            pdf_text = await self._extract_pdf_text(raw_bytes)
            if pdf_text.strip():
                return (
                    pdf_text.strip(),
                    None,
                    self._parse_amount(pdf_text),
                    self._extract_receipt_number(pdf_text),
                )

            ocr_result = await _run_ocr_space(
                file_bytes=raw_bytes,
                file_name=file_name,
                content_type=content_type,
            )
            ocr_text = str(ocr_result.get("raw_text") or "").strip()
            ocr_warning = ocr_result.get("ocr_warning")
            ocr_amount = ocr_result.get("extracted_amount")
            ocr_number = ocr_result.get("receipt_number")
            return (
                ocr_text,
                str(ocr_warning).strip() if ocr_warning else None,
                float(ocr_amount) if isinstance(ocr_amount, (int, float)) else None,
                str(ocr_number).strip() if ocr_number else None,
            )

        return await self._ocr_image(
            raw_bytes,
            content_type,
            file_name=file_name,
        )

    @staticmethod
    def _parse_amount(text_blob: str) -> float | None:
        if not text_blob:
            return None
        matches = AMOUNT_PATTERN.findall(text_blob)
        candidates: list[float] = []
        for raw_num in matches:
            normalized = raw_num.replace("\u00a0", "").replace(" ", "").replace(",", ".")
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

        lines = [line.strip() for line in text_blob.splitlines() if line.strip()]
        for idx, line in enumerate(lines):
            if not RECEIPT_LABEL_PATTERN.search(line):
                continue
            for lookahead in range(idx, min(idx + 8, len(lines))):
                candidate_line = lines[lookahead]
                if lookahead > idx and RECEIPT_LABEL_PATTERN.search(candidate_line):
                    break
                match = RECEIPT_NUMBER_CANDIDATE_PATTERN.search(candidate_line)
                if match:
                    return match.group(0)

        for pattern in RECEIPT_NUMBER_PATTERNS:
            match = pattern.search(text_blob)
            if match:
                return match.group(1).strip()

        fallback_match = re.search(r"\b\d{12,20}\b", text_blob)
        return fallback_match.group(0) if fallback_match else None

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
                return to_receipt_tz(naive_dt.replace(tzinfo=timezone.utc)).astimezone(
                    timezone.utc
                )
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

    async def _resolve_expected_game_amount(self, game_id: uuid.UUID | None) -> Decimal | None:
        if game_id is None:
            return None
        game = await self.games_service.get_game_or_404(game_id)
        for attr in ("entry_fee", "price", "fee", "cost"):
            parsed = _to_decimal_amount(getattr(game, attr, None))
            if parsed is not None:
                return parsed
        return None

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

        extracted_text, _, ocr_amount, _ = await self._extract_text_with_pdf_ocr_fallback(
            raw_bytes=raw_bytes,
            file_name=safe_file_name,
            content_type=normalized_ct,
        )

        detected_recipient, recipient_ok = self._match_recipient(
            extracted_text,
            expected_recipient,
        )
        parsed_amount = self._parse_amount(extracted_text)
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
        receipt_file_bytes: bytes,
        receipt_file_name: str,
        receipt_content_type: str,
        actor_tg_user_id: int,
    ) -> dict:
        await self.communities_service.get_community_or_404(community_id)
        await self.communities_service.ensure_member(community_id, actor_tg_user_id)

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

        safe_file_name = _normalize_filename(receipt_file_name)
        extracted_text, ocr_warning, ocr_amount, ocr_number = (
            await self._extract_text_with_pdf_ocr_fallback(
                raw_bytes=receipt_file_bytes,
                file_name=safe_file_name,
                content_type=normalized_ct,
            )
        )

        amount_float = self._parse_amount(extracted_text)
        if amount_float is None and ocr_amount is not None:
            amount_float = float(ocr_amount)
        parsed_amount = _to_decimal_amount(amount_float)

        receipt_number = (
            ocr_number.strip()
            if isinstance(ocr_number, str) and ocr_number.strip()
            else self._extract_receipt_number(extracted_text)
        )
        clean_receipt_number = receipt_number.strip() if receipt_number else None
        paid_at = self._parse_paid_at(extracted_text)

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

        try:
            async with self.session.begin_nested():
                duplicate = None
                if hasattr(self.repo, "get_transaction_by_receipt_number"):
                    duplicate = await self.repo.get_transaction_by_receipt_number(
                        community_id, clean_receipt_number
                    )
                if duplicate is None:
                    existing_txns = await self.repo.list_player_deposit_transactions(
                        community_id, player_id
                    )
                    duplicate = next(
                        (
                            row
                            for row in existing_txns
                            if isinstance(row, dict)
                            and str(row.get("receipt_number") or "").strip() == clean_receipt_number
                        ),
                        None,
                    )

                if duplicate is not None:
                    duplicate_hit = True
                    existing_dup = duplicate
                else:
                    current_balance = _to_decimal_amount(
                        await self.repo.get_player_group_deposits(community_id, player_id)
                    ) or Decimal("0.00")
                    new_balance = float(
                        (current_balance + parsed_amount).quantize(Decimal("0.01"))
                    )

                    if hasattr(self.repo, "set_player_group_deposit"):
                        await self.repo.set_player_group_deposit(
                            community_id=community_id,
                            player_id=player_id,
                            balance=new_balance,
                        )

                    txn_result = await self.repo.create_deposit_transaction(
                        community_id=community_id,
                        player_id=player_id,
                        amount=float(parsed_amount),
                        txn_type="deposit",
                        game_id=game_id,
                        receipt_number=clean_receipt_number,
                        paid_at=paid_at,
                    )
        except IntegrityError as exc:
            self.session.expire_all()
            logger.warning(
                "Duplicate receipt_number=%s in community_id=%s hit IntegrityError: %s",
                clean_receipt_number,
                community_id,
                exc,
            )
            duplicate_hit = True

        if duplicate_hit:
            payload: dict[str, Any] = {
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
                payload["existing_transaction"] = {
                    "id": str(existing_dup.get("id", "")),
                    "amount": float(existing_dup.get("amount") or 0.0),
                    "txn_type": existing_dup.get("txn_type"),
                    "paid_at": existing_dup.get("paid_at"),
                }
            return payload

        await self.session.commit()

        txn_dict = txn_result if isinstance(txn_result, dict) else {}
        return {
            "success": True,
            "payment_status": "approved",
            "duplicate": False,
            "new_balance": new_balance,
            "transaction": {
                "id": str(txn_dict.get("id", "")),
                "txn_type": txn_dict.get("txn_type", "deposit"),
                "amount": float(txn_dict.get("amount") or parsed_amount),
                "game_id": str(game_id) if game_id else txn_dict.get("game_id"),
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
