from __future__ import annotations

import logging
from typing import Any
import uuid

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile, status
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.core.errors import AppError, NotFoundError
from backend.app.db.session import get_db_session
from backend.app.domains.finance.schemas import (
    CheckDepositResultResponse,
    PaymentReceiptResponse,
)
from backend.app.domains.finance.service import MAX_RECEIPT_FILE_BYTES, FinanceService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/finance", tags=["finance"])


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


def _build_finance_service(session: AsyncSession, bot: Any | None = None) -> FinanceService:
    return FinanceService(session, bot=bot)


async def _read_upload_bytes(file: UploadFile) -> tuple[str, bytes]:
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
    return raw_filename, raw_bytes


async def _get_community_player_or_404(
    session: AsyncSession,
    *,
    player_id: uuid.UUID,
    community_id: uuid.UUID,
) -> dict[str, Any]:
    players_tbl = sa.table(
        "players",
        sa.column("id"),
        sa.column("community_id"),
    )
    stmt = (
        sa.select(sa.func.to_jsonb(players_tbl).label("row_json"))
        .select_from(players_tbl)
        .where(players_tbl.c.id == player_id)
        .limit(1)
    )
    res = await session.execute(stmt)
    row = res.mappings().first()
    row_json = row.get("row_json") if row else None
    if not isinstance(row_json, dict):
        raise NotFoundError("Player not found")

    player_community_id = row_json.get("community_id")
    if player_community_id is not None and str(player_community_id) != str(community_id):
        raise NotFoundError("Player not found in community")

    return row_json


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
    raw_filename, raw_bytes = await _read_upload_bytes(file)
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


@router.get("/player/{player_id}/balance", response_model=float)
async def get_player_balance(
    player_id: uuid.UUID,
    request: Request,
    community_id: uuid.UUID = Query(...),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> float:
    await _get_community_player_or_404(
        session,
        player_id=player_id,
        community_id=community_id,
    )
    service = _build_finance_service(session, bot=_get_bot(request))
    return await service.get_player_balance(community_id, player_id)


@router.get("/player/{player_id}/transactions", response_model=list[dict])
async def list_player_transactions(
    player_id: uuid.UUID,
    request: Request,
    community_id: uuid.UUID = Query(...),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[dict]:
    await _get_community_player_or_404(
        session,
        player_id=player_id,
        community_id=community_id,
    )
    service = _build_finance_service(session, bot=_get_bot(request))
    return await service.list_player_transactions(community_id, player_id)


@router.post("/player/{player_id}/deposit", response_model=dict)
async def player_deposit(
    player_id: uuid.UUID,
    request: Request,
    community_id: uuid.UUID = Query(...),
    amount: float = Query(...),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict:
    await _get_community_player_or_404(
        session,
        player_id=player_id,
        community_id=community_id,
    )
    service = _build_finance_service(session, bot=_get_bot(request))
    return await service.player_deposit(
        community_id=community_id,
        player_id=player_id,
        amount=amount,
        actor_tg_user_id=tg_user_id,
    )


@router.post("/player/{player_id}/game-charge", response_model=dict)
async def game_charge(
    player_id: uuid.UUID,
    request: Request,
    community_id: uuid.UUID = Query(...),
    amount: float = Query(...),
    game_id: uuid.UUID = Query(...),
    signup_id: uuid.UUID | None = Query(default=None),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict:
    await _get_community_player_or_404(
        session,
        player_id=player_id,
        community_id=community_id,
    )
    service = _build_finance_service(session, bot=_get_bot(request))
    return await service.game_charge(
        community_id=community_id,
        player_id=player_id,
        amount=amount,
        game_id=game_id,
        signup_id=signup_id,
        actor_tg_user_id=tg_user_id,
    )


@router.post("/check-deposit", response_model=CheckDepositResultResponse)
async def process_check_deposit(
    request: Request,
    file: UploadFile = File(...),
    community_id: uuid.UUID | None = Query(default=None),
    player_id: uuid.UUID | None = Query(default=None),
    game_id: uuid.UUID | None = Query(default=None),
    game_signup_id: uuid.UUID | None = Query(default=None),
    community_id_form: uuid.UUID | None = Form(default=None, alias="community_id"),
    player_id_form: uuid.UUID | None = Form(default=None, alias="player_id"),
    game_id_form: uuid.UUID | None = Form(default=None, alias="game_id"),
    game_signup_id_form: uuid.UUID | None = Form(default=None, alias="game_signup_id"),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CheckDepositResultResponse:
    resolved_community_id = community_id or community_id_form
    resolved_player_id = player_id or player_id_form
    resolved_game_id = game_id or game_id_form
    resolved_signup_id = game_signup_id or game_signup_id_form

    if not resolved_community_id or not resolved_player_id:
        raise AppError(
            "MISSING_REQUIRED_FIELDS",
            "community_id and player_id are required",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )

    await _get_community_player_or_404(
        session,
        player_id=resolved_player_id,
        community_id=resolved_community_id,
    )

    raw_filename, raw_bytes = await _read_upload_bytes(file)
    service = _build_finance_service(session, bot=_get_bot(request))
    result = await service.process_check_deposit(
        community_id=resolved_community_id,
        player_id=resolved_player_id,
        game_id=resolved_game_id,
        game_signup_id=resolved_signup_id,
        receipt_file_bytes=raw_bytes,
        receipt_file_name=raw_filename,
        receipt_content_type=(file.content_type or "").strip().lower(),
        actor_tg_user_id=tg_user_id,
    )

    return CheckDepositResultResponse.model_validate(result)
