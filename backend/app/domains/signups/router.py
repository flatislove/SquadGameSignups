from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

import sqlalchemy as sa
from fastapi import (
    APIRouter,
    Body,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.core.errors import AppError, NotFoundError
from backend.app.db.session import get_db_session
from backend.app.domains.finance.service import MAX_RECEIPT_FILE_BYTES, FinanceService
from backend.app.domains.games.presets import load_presets_by_community
from backend.app.domains.signups.formatters import parse_decimal_or_default
from backend.app.domains.signups.schemas import (
    AdminAddPlayerSignupRequest,
    ParticipantSignupRequest,
    PaymentStatusChangeRequest,
    PromotionSkipRequest,
    SignupGamePagePayload,
    SignupGroupGame,
    SignupStatusChangeRequest,
    SuggestPlayerSignupRequest,
)
from backend.app.domains.signups.service import SignupsService

router = APIRouter(prefix="/signups", tags=["signups"])

_DEFAULT_ENTRY_FEE = Decimal("0.00")


class SignupEntryPatchRequest(BaseModel):
    signup_status: str | None = None
    payment_status: str | None = None
    payment_due_at: datetime | None = None
    clear_due_at: bool = False


class RefundSignupRequest(BaseModel):
    resolution: Literal["deposit", "cash"] = "deposit"


class PayFromDepositRequest(BaseModel):
    signup_id: UUID | None = None
    target_player_id: UUID | None = None
    community_id: UUID | None = None


class ReceiptConfirmRequest(BaseModel):
    mode: Literal["game", "deposit"] = "game"
    signup_id: UUID | None = None
    target_player_id: UUID | None = None
    community_id: UUID | None = None
    amount: float | None = None
    receipt_number: str | None = None
    raw_text: str | None = None


@dataclass(frozen=True)
class CurrentUser:
    id: UUID
    telegram_id: int
    username: str | None
    display_name: str


def _format_display_name(
    first_name: str | None,
    username: str | None,
    telegram_id: int,
) -> str:
    clean_first = (first_name or "").strip()
    if clean_first:
        return clean_first
    clean_username = (username or "").strip()
    if clean_username:
        return clean_username
    return f"tg_{telegram_id}"


def _get_bot_from_request(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


async def _read_receipt_upload(file: UploadFile) -> tuple[str, bytes]:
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


async def _resolve_game_entry_fee(
    session: AsyncSession,
    *,
    community_id: UUID,
    preset_id: UUID | None,
) -> Decimal:
    presets_by_id, default_presets_by_community = await load_presets_by_community(
        session,
        [community_id],
    )
    preset = presets_by_id.get(preset_id) if preset_id is not None else None
    if preset is None:
        preset = default_presets_by_community.get(community_id)
    raw_fee = preset.get("default_entry_fee") if preset else None
    return parse_decimal_or_default(raw_fee, _DEFAULT_ENTRY_FEE)


async def _resolve_signup_target(
    session: AsyncSession,
    *,
    game_id: UUID,
    tg_user_id: int,
    signup_id: UUID | None,
    target_player_id: UUID | None,
    community_id: UUID | None,
) -> tuple[UUID, UUID, UUID | None, UUID | None]:
    games_tbl = sa.table(
        "games",
        sa.column("id"),
        sa.column("community_id"),
        sa.column("preset_id"),
    )
    game_row = (
        await session.execute(
            sa.select(games_tbl.c.id, games_tbl.c.community_id, games_tbl.c.preset_id)
            .where(games_tbl.c.id == game_id)
            .limit(1)
        )
    ).mappings().first()
    if game_row is None:
        raise NotFoundError("Game not found")

    resolved_community_id = UUID(str(community_id or game_row["community_id"]))
    preset_id = UUID(str(game_row["preset_id"])) if game_row["preset_id"] is not None else None

    players_tbl = sa.table(
        "players",
        sa.column("id"),
        sa.column("community_id"),
        sa.column("telegram_id"),
    )
    resolved_player_id = target_player_id
    if resolved_player_id is None:
        player_row = (
            await session.execute(
                sa.select(players_tbl.c.id)
                .where(
                    players_tbl.c.community_id == resolved_community_id,
                    players_tbl.c.telegram_id == tg_user_id,
                )
                .limit(1)
            )
        ).mappings().first()
        if player_row is None:
            raise NotFoundError("Player not found in community")
        resolved_player_id = UUID(str(player_row["id"]))

    signups_tbl = sa.table(
        "game_signups",
        sa.column("id"),
        sa.column("game_id"),
        sa.column("player_id"),
        sa.column("signup_status"),
    )
    resolved_signup_id = signup_id
    if resolved_signup_id is None:
        signup_row = (
            await session.execute(
                sa.select(signups_tbl.c.id)
                .where(
                    signups_tbl.c.game_id == game_id,
                    signups_tbl.c.player_id == resolved_player_id,
                    sa.cast(signups_tbl.c.signup_status, sa.String) != "cancelled",
                )
                .limit(1)
            )
        ).mappings().first()
        if signup_row is not None:
            resolved_signup_id = UUID(str(signup_row["id"]))

    return resolved_community_id, resolved_player_id, resolved_signup_id, preset_id


async def get_current_user(
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CurrentUser:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    user = await service.get_or_create_current_user(tg_user_id)
    return CurrentUser(
        id=user.id,
        telegram_id=user.tg_user_id,
        username=user.username,
        display_name=_format_display_name(
            user.first_name,
            user.username,
            user.tg_user_id,
        ),
    )


@router.get("/games", response_model=list[SignupGroupGame])
async def list_signup_games(
    request: Request,
    community_id: UUID | None = Query(default=None),
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[SignupGroupGame]:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    return await service.get_available_games(
        community_id=community_id,
        tg_user_id=current_user.telegram_id,
    )


@router.post("/games/{game_id}/pay-deposit", response_model=dict[str, Any])
async def pay_game_from_deposit(
    game_id: UUID,
    payload: PayFromDepositRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    community_id, player_id, signup_id, preset_id = await _resolve_signup_target(
        session,
        game_id=game_id,
        tg_user_id=current_user.telegram_id,
        signup_id=payload.signup_id,
        target_player_id=payload.target_player_id,
        community_id=payload.community_id,
    )
    entry_fee = await _resolve_game_entry_fee(
        session,
        community_id=community_id,
        preset_id=preset_id,
    )
    amount = float(entry_fee)
    if amount <= 0:
        raise AppError(
            "INVALID_ENTRY_FEE",
            "Game entry fee is not configured",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )

    finance = FinanceService(session, bot=_get_bot_from_request(request))
    await finance.communities_service.ensure_member(community_id, current_user.telegram_id)
    charge = await finance.game_charge(
        community_id=community_id,
        player_id=player_id,
        amount=amount,
        game_id=game_id,
        signup_id=signup_id,
        actor_tg_user_id=current_user.telegram_id,
    )
    await finance._mark_game_signup_approved(
        game_id=game_id,
        player_id=player_id,
        game_signup_id=signup_id,
        paid_via_deposit=True,
    )
    return {"payment_status": "approved", **charge}


@router.post("/games/{game_id}/receipt-check", response_model=dict[str, Any])
async def check_game_receipt(
    game_id: UUID,
    request: Request,
    file: UploadFile = File(...),
    signup_id: UUID | None = Form(default=None),
    target_player_id: UUID | None = Form(default=None),
    amount: float | None = Form(default=None),
    community_id: UUID | None = Form(default=None),
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    raw_filename, raw_bytes = await _read_receipt_upload(file)
    finance = FinanceService(session, bot=_get_bot_from_request(request))
    receipt = await finance.upload_receipt(
        game_id=game_id,
        tg_user_id=current_user.telegram_id,
        file_name=raw_filename,
        content_type=(file.content_type or "").strip().lower(),
        raw_bytes=raw_bytes,
    )
    await _resolve_signup_target(
        session,
        game_id=game_id,
        tg_user_id=current_user.telegram_id,
        signup_id=signup_id,
        target_player_id=target_player_id,
        community_id=community_id,
    )
    status_value = (
        receipt.status.value if hasattr(receipt.status, "value") else str(receipt.status)
    )
    approved = status_value == "verified"
    return {
        "success": approved,
        "payment_status": "approved" if approved else "pending",
        "receipt_id": str(receipt.id),
        "amount": float(receipt.amount) if receipt.amount is not None else amount,
        "recipient": receipt.detected_recipient or receipt.expected_recipient,
        "raw_text": receipt.extracted_text,
        "rejection_reason": receipt.rejection_reason,
    }


@router.post("/games/{game_id}/receipt-confirm", response_model=dict[str, Any])
async def confirm_game_receipt(
    game_id: UUID,
    payload: ReceiptConfirmRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    community_id, player_id, signup_id, _ = await _resolve_signup_target(
        session,
        game_id=game_id,
        tg_user_id=current_user.telegram_id,
        signup_id=payload.signup_id,
        target_player_id=payload.target_player_id,
        community_id=payload.community_id,
    )
    finance = FinanceService(session, bot=_get_bot_from_request(request))
    await finance.communities_service.ensure_member(community_id, current_user.telegram_id)
    await finance._mark_game_signup_approved(
        game_id=game_id,
        player_id=player_id,
        game_signup_id=signup_id,
        paid_via_deposit=False,
    )
    return {
        "status": "ok",
        "payment_status": "approved",
        "signup_id": str(signup_id) if signup_id else None,
        "player_id": str(player_id),
    }


@router.get("/{game_id}", response_model=SignupGamePagePayload)
async def get_signup_game_details(
    game_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> SignupGamePagePayload:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    return await service.get_game_details(
        game_id=game_id,
        user_id=current_user.id,
        tg_user_id=current_user.telegram_id,
        telegram_username=current_user.username,
        display_name=current_user.display_name,
    )


@router.post("/{game_id}", status_code=status.HTTP_204_NO_CONTENT)
async def create_game_signup(
    game_id: UUID,
    request: Request,
    payload: ParticipantSignupRequest | None = Body(default=None),
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.signup_for_game(
        game_id=game_id,
        user_id=current_user.id,
        tg_user_id=current_user.telegram_id,
        telegram_username=current_user.username,
        display_name=current_user.display_name,
        voluntary_reserve=bool(payload.voluntary_reserve) if payload is not None else False,
    )


@router.post("/{game_id}/suggestions", status_code=status.HTTP_204_NO_CONTENT)
async def suggest_player_signup(
    game_id: UUID,
    payload: SuggestPlayerSignupRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.suggest_player_for_game(
        game_id=game_id,
        target_player_id=payload.player_id,
        target_player_name=payload.player_name,
        suggester_user_id=current_user.id,
        suggester_tg_user_id=current_user.telegram_id,
        suggester_username=current_user.username,
        suggester_display_name=current_user.display_name,
    )


@router.delete("/{game_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_game_signup(
    game_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.cancel_signup(
        game_id=game_id,
        user_id=current_user.id,
        tg_user_id=current_user.telegram_id,
        telegram_username=current_user.username,
        display_name=current_user.display_name,
    )


@router.post("/{game_id}/entries", status_code=status.HTTP_204_NO_CONTENT)
async def add_player_signup_entry(
    game_id: UUID,
    payload: AdminAddPlayerSignupRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.admin_service.add_player_to_game(
        game_id=game_id,
        player_id=payload.player_id,
        signup_kind=payload.signup_kind.value,
        signup_status=payload.signup_status.value if payload.signup_status is not None else None,
        assign_wildcard=payload.assign_wildcard,
        actor_tg_user_id=current_user.telegram_id,
    )


@router.delete("/{game_id}/entries/{signup_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_game_signup_entry(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    reject_plus_one: bool = Query(default=False),
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.admin_service.remove_signup_entry(
        game_id=game_id,
        signup_id=signup_id,
        reject_plus_one=reject_plus_one,
        actor_tg_user_id=current_user.telegram_id,
    )


@router.patch("/{game_id}/entries/{entry_id}/payment", status_code=status.HTTP_204_NO_CONTENT)
async def update_signup_entry_payment(
    game_id: UUID,
    entry_id: UUID,
    payload: PaymentStatusChangeRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    payment_val = (
        payload.payment_status.value
        if hasattr(payload.payment_status, "value")
        else str(payload.payment_status)
    )
    await service.change_payment_status(
        game_id=game_id,
        signup_id=entry_id,
        payment_status=payment_val,
        payment_due_at=payload.payment_due_at,
        clear_due_at=payload.clear_due_at,
        actor_tg_user_id=current_user.telegram_id,
    )


@router.patch("/{game_id}/entries/{entry_id}/skip-promotion", status_code=status.HTTP_204_NO_CONTENT)
async def update_signup_entry_skip_promotion(
    game_id: UUID,
    entry_id: UUID,
    payload: PromotionSkipRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.admin_service.set_skip_next_promotion(
        game_id=game_id,
        signup_id=entry_id,
        skip_next_promotion=payload.skip_next_promotion,
        actor_tg_user_id=current_user.telegram_id,
    )


@router.patch("/{game_id}/entries/{entry_id}/status", status_code=status.HTTP_204_NO_CONTENT)
async def update_signup_entry_status(
    game_id: UUID,
    entry_id: UUID,
    payload: SignupEntryPatchRequest,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    if payload.payment_status is not None:
        payment_req = PaymentStatusChangeRequest.model_validate(
            {
                "payment_status": payload.payment_status,
                "payment_due_at": payload.payment_due_at,
                "clear_due_at": payload.clear_due_at,
            }
        )
        payment_val = (
            payment_req.payment_status.value
            if hasattr(payment_req.payment_status, "value")
            else str(payment_req.payment_status)
        )
        await service.change_payment_status(
            game_id=game_id,
            signup_id=entry_id,
            payment_status=payment_val,
            payment_due_at=payment_req.payment_due_at,
            clear_due_at=payment_req.clear_due_at,
            actor_tg_user_id=current_user.telegram_id,
        )
        return

    if payload.signup_status is not None:
        status_req = SignupStatusChangeRequest.model_validate(
            {"signup_status": payload.signup_status}
        )
        status_val = (
            status_req.signup_status.value
            if hasattr(status_req.signup_status, "value")
            else str(status_req.signup_status)
        )
        await service.change_signup_status(
            game_id=game_id,
            signup_id=entry_id,
            signup_status=status_val,
            actor_tg_user_id=current_user.telegram_id,
        )
        return

    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail="Expected signup_status or payment_status in request body",
    )


@router.post("/{game_id}/entries/{signup_id}/pay", status_code=status.HTTP_204_NO_CONTENT)
async def mark_signup_paid(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    await service.mark_signup_paid(
        game_id=game_id,
        signup_id=signup_id,
        actor_tg_user_id=current_user.telegram_id,
    )


@router.post("/{game_id}/entries/{signup_id}/pay-with-balance", response_model=dict[str, Any])
async def pay_signup_with_balance(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    result = await service.mark_signup_paid(
        game_id=game_id,
        signup_id=signup_id,
        actor_tg_user_id=current_user.telegram_id,
    )
    return result if isinstance(result, dict) else {"status": "ok"}


@router.post("/{game_id}/entries/{signup_id}/refund", response_model=dict[str, Any])
async def refund_signup(
    game_id: UUID,
    signup_id: UUID,
    request: Request,
    payload: RefundSignupRequest | None = Body(default=None),
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    service = SignupsService(session, bot=_get_bot_from_request(request))
    resolution = payload.resolution if payload is not None else "deposit"
    if resolution == "cash" and hasattr(service.payment_service, "refund_cash"):
        result = await service.payment_service.refund_cash(
            game_id=game_id,
            signup_id=signup_id,
            actor_tg_user_id=current_user.telegram_id,
        )
    else:
        result = await service.refund_to_balance(
            game_id=game_id,
            signup_id=signup_id,
            actor_tg_user_id=current_user.telegram_id,
        )
    return result if isinstance(result, dict) else {"status": "ok"}
