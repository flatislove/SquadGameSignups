from __future__ import annotations

import logging
from typing import Any
import uuid

from fastapi import APIRouter, Depends, File, Request, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.core.errors import AppError
from backend.app.db.session import get_db_session
from backend.app.domains.finance.schemas import PaymentReceiptResponse
from backend.app.domains.finance.service import MAX_RECEIPT_FILE_BYTES, FinanceService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/finance", tags=["finance"])


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


def _build_finance_service(session: AsyncSession, bot: Any | None = None) -> FinanceService:
    return FinanceService(session, bot=bot)


@router.post(
    "/games/{game_id}/receipts",
    response_model=PaymentReceiptResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_game_receipt(
    game_id: uuid.UUID,
    request: Request,
    file: UploadFile = File(...),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> PaymentReceiptResponse:
    raw_filename = (file.filename or "").strip() or "receipt"

    raw_bytes = await file.read(MAX_RECEIPT_FILE_BYTES + 1)
    if len(raw_bytes) > MAX_RECEIPT_FILE_BYTES:
        max_mb = max(1, MAX_RECEIPT_FILE_BYTES // (1024 * 1024))
        raise AppError(
            "FILE_TOO_LARGE",
            f"Receipt file exceeds maximum size of {max_mb} MB",
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        )
    if not raw_bytes:
        raise AppError(
            "EMPTY_FILE",
            "Receipt file is empty",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )

    service = _build_finance_service(session, bot=_get_bot(request))
    receipt = await service.upload_receipt(
        game_id=game_id,
        tg_user_id=tg_user_id,
        file_name=raw_filename,
        content_type=(file.content_type or "").strip().lower(),
        raw_bytes=raw_bytes,
    )
    return PaymentReceiptResponse.model_validate(receipt)


@router.get("/games/{game_id}/receipts", response_model=list[PaymentReceiptResponse])
async def list_game_receipts(
    game_id: uuid.UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[PaymentReceiptResponse]:
    service = _build_finance_service(session, bot=_get_bot(request))
    receipts = await service.list_game_receipts(game_id, tg_user_id)
    return [PaymentReceiptResponse.model_validate(r) for r in receipts]
