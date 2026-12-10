from __future__ import annotations

import hashlib
import io
import re
import uuid

import httpx
from PIL import Image
from pypdf import PdfReader
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.errors import AppError
from backend.app.core.time import to_receipt_tz, utc_now
from backend.app.domains.auth.service import AuthService
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.finance.models import PaymentReceipt, ReceiptStatus
from backend.app.domains.finance.repository import FinanceRepository
from backend.app.domains.games.service import GamesService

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


class FinanceService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = FinanceRepository(session)
        self.games_service = GamesService(session)
        self.communities_service = CommunitiesService(session)
        self.auth_service = AuthService(session)

    async def _extract_pdf_text(self, raw_bytes: bytes) -> str:
        reader = PdfReader(io.BytesIO(raw_bytes))
        pages_text = [(page.extract_text() or "").strip() for page in reader.pages]
        return "\n".join(t for t in pages_text if t)

    async def _ocr_image(self, raw_bytes: bytes, content_type: str) -> str:
        if not settings.ocr_space_api_key:
            return ""

        with Image.open(io.BytesIO(raw_bytes)) as img:
            img.verify()

        ext = "jpg"
        if content_type == "image/png":
            ext = "png"
        elif content_type == "image/webp":
            ext = "webp"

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

        parsed_results = payload.get("ParsedResults") or []
        if not parsed_results:
            return ""
        return str(parsed_results[0].get("ParsedText") or "").strip()

    @staticmethod
    def _parse_amount(text_blob: str) -> float | None:
        matches = AMOUNT_PATTERN.findall(text_blob)
        candidates: list[float] = []
        for raw_num in matches:
            normalized = raw_num.replace(",", ".")
            try:
                val = float(normalized)
            except ValueError:
                continue
            if 50.0 <= val <= 5_000_000.0:
                candidates.append(val)
        return max(candidates) if candidates else None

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
            raise AppError("EMPTY_FILE", "Uploaded receipt file is empty")
        if file_size > MAX_RECEIPT_FILE_BYTES:
            raise AppError(
                "FILE_TOO_LARGE",
                f"Receipt file exceeds maximum size of {MAX_RECEIPT_FILE_BYTES // (1024 * 1024)} MB",
            )

        normalized_ct = (content_type or "").lower().split(";", 1)[0].strip()
        if normalized_ct not in ALLOWED_CONTENT_TYPES:
            raise AppError("UNSUPPORTED_MEDIA_TYPE", "Unsupported receipt file format")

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

        receipt = await self.repo.create_receipt(
            game_id=game_id,
            user_id=user.id,
            file_name=file_name or "receipt",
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
