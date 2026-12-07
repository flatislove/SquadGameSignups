from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, File, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError
from backend.app.db.session import get_db_session
from backend.app.domains.auth.router import get_current_tg_user_id
from backend.app.domains.finance.schemas import PaymentReceiptResponse
from backend.app.domains.finance.service import MAX_RECEIPT_FILE_BYTES, FinanceService

router = APIRouter(prefix="/finance", tags=["finance"])


@router.post(
    "/games/{game_id}/receipts",
    response_model=PaymentReceiptResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_game_receipt(
    game_id: uuid.UUID,
    file: UploadFile = File(...),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> PaymentReceiptResponse:
    raw_bytes = await file.read(MAX_RECEIPT_FILE_BYTES + 1)
    if len(raw_bytes) > MAX_RECEIPT_FILE_BYTES:
        raise AppError(
            "FILE_TOO_LARGE",
            f"Receipt file exceeds maximum size of {MAX_RECEIPT_FILE_BYTES // (1024 * 1024)} MB",
        )

    service = FinanceService(session)
    receipt = await service.upload_receipt(
        game_id=game_id,
        tg_user_id=tg_user_id,
        file_name=file.filename or "receipt",
        content_type=file.content_type or "",
        raw_bytes=raw_bytes,
    )
    return PaymentReceiptResponse.model_validate(receipt)


@router.get("/games/{game_id}/receipts", response_model=list[PaymentReceiptResponse])
async def list_game_receipts(
    game_id: uuid.UUID,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[PaymentReceiptResponse]:
    service = FinanceService(session)
    receipts = await service.list_game_receipts(game_id, tg_user_id)
    return [PaymentReceiptResponse.model_validate(r) for r in receipts]