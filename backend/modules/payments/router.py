from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.core.auth import CurrentUser, get_current_user
from backend.core.errors import AppError
from backend.modules.payments.schemas import DepositTxnCreateSchema
from backend.modules.payments.service import PaymentsService

router = APIRouter(prefix="/api/payments", tags=["payments"])
service = PaymentsService()


@router.get("/balance")
async def get_balance(
    chat_id: int = Query(...),
    player_id: str = Query(...),
    _: CurrentUser = Depends(get_current_user),
):
    return {"chat_id": chat_id, "player_id": player_id, "balance": await service.get_balance(chat_id, player_id)}


@router.post("/transactions")
async def create_transaction(payload: DepositTxnCreateSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "transaction": await service.create_transaction(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/transactions")
async def list_transactions(
    chat_id: int = Query(...),
    player_id: str | None = Query(default=None),
    _: CurrentUser = Depends(get_current_user),
):
    return {"transactions": await service.list_transactions(chat_id=chat_id, player_id=player_id)}