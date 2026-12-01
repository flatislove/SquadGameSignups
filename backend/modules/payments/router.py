from __future__ import annotations

import asyncio
import base64
from datetime import datetime
import json
import logging
import math
import re
from typing import Any
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from backend.core.auth import get_current_user
from backend.core.config import settings
from backend.core.db import get_db
from backend.core.permissions import assert_self_or_admin, resolve_access_context
from backend.modules.payments.ocr import (
    extract_text_from_image_bytes,
    extract_text_from_pdf_bytes,
)
from backend.modules.payments.parser import parse_receipt_text
from backend.modules.payments.repository import (
    get_parsed_receipt,
    get_player_deposit_balance,
    get_player_deposit_summary,
    is_receipt_number_globally_used,
    load_active_games_with_signups,
    mark_receipt_number_used,
    persist_player_paid,
    process_receipt_auto_allocation,
    record_receipt_verification,
    save_parsed_receipt,
)
from backend.modules.payments.schemas import (
    MarkPaidResponse,
    ParsedReceipt,
    ReceiptEvaluationResponse,
    ReceiptUploadRequest,
    ReceiptUploadResponse,
)
from backend.modules.payments.validator import (
    INVALID_RECEIPT_MESSAGE,
    VALID_RECEIPT_MESSAGE,
    evaluate_receipt_against_games,
)
from backend.modules.signups.helpers import find_player_by_telegram

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/receipts", tags=["receipts"])


class ReceiptInputPayload(BaseModel):
    receipt_id: str | None = None
    amount: int | float | str | None = None
    currency: str = "KZT"
    recipient: str | None = None
    sender: str | None = None
    receipt_number: str | None = None
    paid_at: str | datetime | None = None
    raw_text: str = ""
    chat_id: int | str | None = None
    message_id: int | str | None = None


class EligibleGamesRequest(BaseModel):
    receipt_id: str | None = None
    receipt: ReceiptInputPayload | None = None


class MarkPaidPayload(BaseModel):
    receipt_id: str | None = None
    game_id: str
    signup_id: str
    receipt: ReceiptInputPayload | None = None
    chat_id: int | str | None = None
    message_id: int | str | None = None


class DepositTopupRequest(BaseModel):
    chat_id: int | str
    receipt_id: str | None = None
    receipt: ReceiptInputPayload | None = None


class DepositTopupResponse(BaseModel):
    ok: bool
    is_valid: bool
    message: str
    deposit_balance: float = 0.0
    charged_signups: list[dict[str, Any]] = []


def _parse_int_amount(raw: Any) -> int | None:
    if raw is None or raw == "" or isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw
    if isinstance(raw, float):
        return int(round(raw)) if math.isfinite(raw) else None
    match = re.search(r"-?\d+(?:[.,]\d+)?", str(raw).replace("\u00a0", " "))
    if not match:
        return None
    token = match.group(0).replace(",", ".")
    try:
        val = float(token)
    except ValueError:
        return None
    return int(round(val)) if math.isfinite(val) else None


def _parse_paid_at(raw: Any) -> datetime | None:
    if not raw:
        return None
    if isinstance(raw, datetime):
        return raw
    text = str(raw).strip()
    for fmt in (
        "%Y-%m-%dT%H:%M:%S%z",
        "%Y-%m-%dT%H:%M:%S.%f%z",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%d.%m.%Y %H:%M",
        "%d.%m.%Y",
    ):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


def _build_receipt_id_with_meta(
    base_id: str,
    chat_id: int | str | None = None,
    message_id: int | str | None = None,
) -> str:
    if not chat_id and message_id is None:
        return base_id
    payload = json.dumps({"c": chat_id, "m": message_id}, separators=(",", ":")).encode("utf-8")
    encoded = base64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")
    return f"{base_id}__{encoded}"


def _extract_msg_meta(receipt_id: str | None) -> tuple[int | str | None, int | None]:
    if not receipt_id or "__" not in str(receipt_id):
        return None, None
    encoded = str(receipt_id).split("__", 1)[1].strip()
    if not encoded:
        return None, None
    try:
        b64 = encoded.replace("-", "+").replace("_", "/")
        b64 += "=" * ((4 - len(b64) % 4) % 4)
        obj = json.loads(base64.urlsafe_b64decode(b64).decode("utf-8"))
        if not isinstance(obj, dict):
            return None, None
        chat_id = obj.get("c") or None
        raw_mid = obj.get("m")
        message_id = int(raw_mid) if raw_mid is not None and str(raw_mid).lstrip("-").isdigit() else None
        return chat_id, message_id
    except Exception:
        return None, None


def _normalize_chat_id(raw_chat_id: int | str | None) -> int | str | None:
    if raw_chat_id is None:
        return None
    if isinstance(raw_chat_id, int):
        return raw_chat_id
    s = str(raw_chat_id).strip()
    if not s:
        return None
    try:
        return int(s)
    except ValueError:
        return s


def _normalize_message_id(raw_mid: int | str | None) -> int | None:
    if raw_mid is None:
        return None
    try:
        val = int(raw_mid)
        return val if val > 0 else None
    except (TypeError, ValueError):
        return None


def _is_unique_violation(exc: Exception) -> bool:
    err_str = str(exc).lower()
    return (
        "23505" in err_str
        or "409" in err_str
        or "duplicate key" in err_str
        or "uq_receipt_verifications_chat_number" in err_str
    )


def _check_upload_bytes_limit(data: bytes | None, label: str) -> None:
    if data is None:
        return
    max_mb = int(getattr(settings, "MAX_UPLOAD_MB", 10) or 10)
    max_bytes = max(1, max_mb) * 1024 * 1024
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"Превышен максимальный размер {label} ({max_mb} МБ)",
        )


def _build_receipt_from_payload(
    receipt_id: str | None,
    payload: ReceiptInputPayload | None,
) -> ParsedReceipt | None:
    if not payload:
        return None
    amount = _parse_int_amount(payload.amount)
    receipt_number = (payload.receipt_number or "").strip() or None
    recipient = (payload.recipient or "").strip() or None
    sender = (payload.sender or "").strip() or None
    paid_at = _parse_paid_at(payload.paid_at)

    if amount is None and not receipt_number and not recipient and paid_at is None:
        return None

    clean_id = (receipt_id or payload.receipt_id or uuid4().hex).split("__", 1)[0]
    return ParsedReceipt(
        receipt_id=clean_id,
        amount=amount,
        currency=(payload.currency or "KZT").strip() or "KZT",
        recipient=recipient,
        sender=sender,
        receipt_number=receipt_number,
        paid_at=paid_at,
        raw_text=payload.raw_text or "",
    )


def _resolve_receipt(
    receipt_id: str | None,
    payload_receipt: ReceiptInputPayload | None,
) -> ParsedReceipt | None:
    fresh = _build_receipt_from_payload(receipt_id, payload_receipt)
    if fresh:
        save_parsed_receipt(fresh)
        return fresh
    if receipt_id:
        base_id = str(receipt_id).split("__", 1)[0]
        return get_parsed_receipt(receipt_id) or get_parsed_receipt(base_id)
    return None


def _decode_base64_field(value: str | None, field_name: str) -> bytes | None:
    if not value:
        return None
    clean = value.strip()
    if "," in clean and clean.startswith("data:"):
        clean = clean.split(",", 1)[1]
    try:
        return base64.b64decode(clean, validate=True)
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Некорректный base64 для поля {field_name}",
        ) from exc


def build_receipt_page_url(receipt_id: str, base_webapp_url: str = "") -> str | None:
    if not receipt_id:
        return None
    bot_username = settings.clean_bot_username
    if not bot_username:
        return None
    return f"https://t.me/{bot_username}?startapp=receipt_{quote(receipt_id)}"


def _sanitize_evaluation_response(evaluation: ReceiptEvaluationResponse) -> ReceiptEvaluationResponse:
    is_valid = bool(evaluation.is_valid)
    return ReceiptEvaluationResponse(
        is_valid=is_valid,
        summary_message=VALID_RECEIPT_MESSAGE if is_valid else INVALID_RECEIPT_MESSAGE,
        errors=list(evaluation.errors or []),
        eligible_games=list(evaluation.eligible_games or []),
    )


def apply_receipt_to_group_deposit(
    *,
    chat_id: int | str,
    player_id: str,
    receipt: ParsedReceipt,
) -> tuple[bool, float, list[dict[str, Any]], str | None]:
    clean_num = str(receipt.receipt_number or "").strip()
    amount = float(receipt.amount or 0.0)
    current_bal = get_player_deposit_balance(chat_id, player_id)
    if not clean_num or amount <= 0.0:
        return False, current_bal, [], "В чеке не указан номер или корректная сумма"

    if is_receipt_number_globally_used(chat_id, clean_num):
        return False, current_bal, [], "Этот номер чека уже был использован"

    try:
        verification_id = record_receipt_verification(
            chat_id=chat_id,
            player_id=player_id,
            receipt_id=receipt.receipt_id,
            receipt_number=clean_num,
            amount=amount,
            status="accepted",
            raw_text=receipt.raw_text or "",
        )
    except Exception as exc:
        if _is_unique_violation(exc):
            logger.info(
                "Duplicate receipt_number=%s in chat_id=%s ignored (conflict)",
                clean_num,
                chat_id,
            )
            return False, get_player_deposit_balance(chat_id, player_id), [], "Этот номер чека уже был использован"
        raise

    final_balance, charged_signups = process_receipt_auto_allocation(
        chat_id=chat_id,
        player_id=player_id,
        amount=amount,
        receipt_verification_id=verification_id,
    )
    return True, final_balance, charged_signups, None


def process_receipt_payload(
    raw_text: str | None = None,
    pdf_bytes: bytes | None = None,
    image_bytes: bytes | None = None,
    webapp_base_url: str = "",
    chat_id: int | str | None = None,
    message_id: int | str | None = None,
    receipt_id: str | None = None,
) -> ReceiptUploadResponse:
    text = (raw_text or "").strip()
    if not text and pdf_bytes:
        text = extract_text_from_pdf_bytes(pdf_bytes)
    if not text and image_bytes:
        text = extract_text_from_image_bytes(image_bytes)

    raw_id = (receipt_id or "").strip()
    base_id = raw_id.split("__", 1)[0] if raw_id else uuid4().hex
    resolved_receipt_id = _build_receipt_id_with_meta(
        base_id=base_id,
        chat_id=chat_id,
        message_id=message_id,
    )
    logger.info("Receipt %s extracted text length=%d", resolved_receipt_id, len(text))

    parsed = parse_receipt_text(receipt_id=base_id, raw_text=text)
    save_parsed_receipt(parsed)

    games, used_by_game = load_active_games_with_signups()
    norm_chat_id = _normalize_chat_id(chat_id)
    if norm_chat_id is not None and parsed.receipt_number:
        if is_receipt_number_globally_used(norm_chat_id, parsed.receipt_number):
            for g in games:
                if g.get("chat_id") is not None and str(g.get("chat_id")) == str(norm_chat_id):
                    used_by_game.setdefault(str(g["id"]), set()).add(str(parsed.receipt_number).strip())

    evaluation = _sanitize_evaluation_response(
        evaluate_receipt_against_games(
            receipt=parsed,
            games=games,
            used_numbers_by_game=used_by_game,
        )
    )

    if evaluation.is_valid:
        tag = VALID_RECEIPT_MESSAGE
        button_text = "Отметить оплату"
    else:
        tag = INVALID_RECEIPT_MESSAGE
        button_text = "Открыть"

    button_url = build_receipt_page_url(
        receipt_id=resolved_receipt_id,
        base_webapp_url=webapp_base_url,
    )

    return ReceiptUploadResponse(
        receipt_id=resolved_receipt_id,
        tag=tag,
        button_text=button_text,
        button_url=button_url,
        evaluation=evaluation,
        parsed=parsed,
    )


@router.get("/deposit")
async def get_group_deposit_summary(
    chat_id: int | str = Query(...),
    tg_user_id: int | None = Query(default=None),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    raw_user_id = user.get("id")
    if not raw_user_id:
        raise HTTPException(status_code=401, detail="Unauthorized")
    try:
        auth_user_id = int(raw_user_id)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=401, detail="Invalid user identifier") from exc

    target_user_id = tg_user_id if tg_user_id is not None else auth_user_id
    norm_chat_id = _normalize_chat_id(chat_id)
    if norm_chat_id is None:
        raise HTTPException(status_code=400, detail="Некорректный chat_id")

    int_chat_id = norm_chat_id if isinstance(norm_chat_id, int) else None
    await resolve_access_context(user_id=auth_user_id, chat_id=int_chat_id)

    db = get_db()
    player_rec = await find_player_by_telegram(db, target_user_id, norm_chat_id)
    if not player_rec or not player_rec.get("id"):
        return {
            "chat_id": norm_chat_id,
            "balance": 0.0,
            "deposit_balance": 0.0,
            "transactions": [],
            "writeoffs": [],
            "last_topup_at": None,
        }

    player_id = str(player_rec["id"])
    summary = await asyncio.to_thread(get_player_deposit_summary, norm_chat_id, player_id)
    if isinstance(summary, dict):
        bal = summary.get("balance", summary.get("deposit_balance", 0.0))
        txs = summary.get("transactions") or []
        writeoffs = summary.get("writeoffs") or []
        return {
            **summary,
            "chat_id": norm_chat_id,
            "balance": bal,
            "deposit_balance": bal,
            "transactions": txs,
            "writeoffs": writeoffs,
        }

    bal = await asyncio.to_thread(get_player_deposit_balance, norm_chat_id, player_id)
    return {
        "chat_id": norm_chat_id,
        "balance": bal,
        "deposit_balance": bal,
        "transactions": [],
        "writeoffs": [],
        "last_topup_at": None,
    }


@router.post("/upload", response_model=ReceiptUploadResponse)
async def upload_receipt(payload: ReceiptUploadRequest) -> ReceiptUploadResponse:
    pdf_bytes = _decode_base64_field(payload.pdf_base64, "pdf_base64")
    _check_upload_bytes_limit(pdf_bytes, "PDF-файла")

    image_bytes = _decode_base64_field(payload.image_base64, "image_base64")
    _check_upload_bytes_limit(image_bytes, "изображения")

    clean_text = (payload.raw_text or "").strip()
    if not clean_text and pdf_bytes is None and image_bytes is None:
        raise HTTPException(
            status_code=400,
            detail="Не переданы данные чека (текст, PDF или изображение)",
        )

    return await asyncio.to_thread(
        process_receipt_payload,
        raw_text=clean_text,
        pdf_bytes=pdf_bytes,
        image_bytes=image_bytes,
        webapp_base_url=payload.webapp_base_url,
    )


@router.post("/deposit-topup", response_model=DepositTopupResponse)
async def topup_group_deposit_by_receipt(
    payload: DepositTopupRequest,
    user: dict = Depends(get_current_user),
) -> DepositTopupResponse:
    raw_user_id = user.get("id")
    if not raw_user_id:
        raise HTTPException(status_code=401, detail="Unauthorized")
    try:
        tg_user_id = int(raw_user_id)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=401, detail="Invalid user identifier") from exc

    norm_chat_id = _normalize_chat_id(payload.chat_id)
    if norm_chat_id is None:
        raise HTTPException(status_code=400, detail="Некорректный chat_id")

    int_chat_id = norm_chat_id if isinstance(norm_chat_id, int) else None
    await resolve_access_context(user_id=tg_user_id, chat_id=int_chat_id)

    receipt = _resolve_receipt(payload.receipt_id, payload.receipt)
    if not receipt:
        raise HTTPException(status_code=400, detail="Не переданы данные чека")

    db = get_db()
    player_rec = await find_player_by_telegram(db, tg_user_id, norm_chat_id)
    if not player_rec or not player_rec.get("id"):
        raise HTTPException(status_code=404, detail="Профиль игрока в группе не найден")
    player_id = str(player_rec["id"])

    games, used_by_game = await asyncio.to_thread(load_active_games_with_signups)
    group_games = [
        g for g in games
        if g.get("chat_id") is not None and str(g.get("chat_id")) == str(norm_chat_id)
    ]

    already_used = False
    if receipt.receipt_number and await asyncio.to_thread(
        is_receipt_number_globally_used, norm_chat_id, receipt.receipt_number
    ):
        already_used = True
        for g in group_games:
            used_by_game.setdefault(str(g["id"]), set()).add(str(receipt.receipt_number).strip())

    evaluation = _sanitize_evaluation_response(
        evaluate_receipt_against_games(
            receipt=receipt,
            games=group_games,
            used_numbers_by_game=used_by_game,
        )
    )

    if not evaluation.is_valid:
        bal = await asyncio.to_thread(get_player_deposit_balance, norm_chat_id, player_id)
        reason = "Этот номер чека уже был использован" if already_used else INVALID_RECEIPT_MESSAGE
        return DepositTopupResponse(
            ok=False,
            is_valid=False,
            message=reason,
            deposit_balance=bal,
            charged_signups=[],
        )

    applied, final_balance, charged_signups, reject_reason = await asyncio.to_thread(
        apply_receipt_to_group_deposit,
        chat_id=norm_chat_id,
        player_id=player_id,
        receipt=receipt,
    )
    if not applied:
        return DepositTopupResponse(
            ok=False,
            is_valid=False,
            message=reject_reason or INVALID_RECEIPT_MESSAGE,
            deposit_balance=final_balance,
            charged_signups=[],
        )

    return DepositTopupResponse(
        ok=True,
        is_valid=True,
        message=VALID_RECEIPT_MESSAGE,
        deposit_balance=final_balance,
        charged_signups=charged_signups,
    )


@router.post("/eligible-games", response_model=ReceiptEvaluationResponse)
async def get_eligible_games_for_receipt(payload: EligibleGamesRequest) -> ReceiptEvaluationResponse:
    receipt = _resolve_receipt(payload.receipt_id, payload.receipt)
    if not receipt:
        raise HTTPException(status_code=400, detail="Не переданы данные чека")

    games, used_by_game = await asyncio.to_thread(load_active_games_with_signups)
    return _sanitize_evaluation_response(
        evaluate_receipt_against_games(
            receipt=receipt,
            games=games,
            used_numbers_by_game=used_by_game,
        )
    )


@router.get("/{receipt_id}", response_model=ReceiptEvaluationResponse)
async def get_receipt_evaluation(receipt_id: str) -> ReceiptEvaluationResponse:
    base_id = str(receipt_id).split("__", 1)[0]
    receipt = get_parsed_receipt(receipt_id) or get_parsed_receipt(base_id)
    if not receipt:
        raise HTTPException(status_code=404, detail="Чек не найден")

    games, used_by_game = await asyncio.to_thread(load_active_games_with_signups)
    return _sanitize_evaluation_response(
        evaluate_receipt_against_games(
            receipt=receipt,
            games=games,
            used_numbers_by_game=used_by_game,
        )
    )


@router.post("/mark-paid", response_model=MarkPaidResponse)
async def mark_player_paid(
    payload: MarkPaidPayload,
    user: dict = Depends(get_current_user),
) -> MarkPaidResponse:
    raw_user_id = user.get("id")
    if not raw_user_id:
        raise HTTPException(status_code=401, detail="Unauthorized")
    tg_user_id = int(raw_user_id)

    receipt = _resolve_receipt(payload.receipt_id, payload.receipt)
    if not receipt:
        raise HTTPException(status_code=404, detail="Чек не найден")

    games, used_by_game = await asyncio.to_thread(load_active_games_with_signups)
    game = next((g for g in games if str(g["id"]) == str(payload.game_id)), None)
    if not game:
        raise HTTPException(status_code=404, detail="Игра не найдена")

    meta_chat_id, meta_msg_id = _extract_msg_meta(payload.receipt_id)
    chat_id = _normalize_chat_id(
        payload.chat_id
        if payload.chat_id is not None
        else (
            payload.receipt.chat_id
            if payload.receipt and payload.receipt.chat_id is not None
            else (meta_chat_id if meta_chat_id is not None else game.get("chat_id"))
        )
    )
    int_chat_id = chat_id if isinstance(chat_id, int) else None

    target_signup = next(
        (s for s in game.get("signups", []) if str(s.get("signup_id")) == str(payload.signup_id)),
        None,
    )
    if not target_signup:
        raise HTTPException(status_code=404, detail="Участник не найден в записи на игру")

    player_id = target_signup.get("player_id")
    ctx = await resolve_access_context(
        user_id=tg_user_id,
        chat_id=int_chat_id,
        game_id=str(payload.game_id),
        player_id=player_id,
    )
    assert_self_or_admin(ctx, player_id)

    evaluation = _sanitize_evaluation_response(
        evaluate_receipt_against_games(
            receipt=receipt,
            games=[game],
            used_numbers_by_game=used_by_game,
        )
    )
    if not evaluation.is_valid or not evaluation.eligible_games:
        raise HTTPException(status_code=400, detail=INVALID_RECEIPT_MESSAGE)

    if target_signup.get("is_paid"):
        raise HTTPException(status_code=400, detail="Оплата этому участнику уже проставлена")

    if not receipt.receipt_number or receipt.amount is None:
        raise HTTPException(status_code=400, detail="В чеке отсутствует номер или сумма оплаты")

    player_name = str(target_signup.get("name") or f"Участник {payload.signup_id}")
    raw_mid = (
        payload.message_id
        if payload.message_id is not None
        else (payload.receipt.message_id if payload.receipt and payload.receipt.message_id is not None else meta_msg_id)
    )
    message_id = _normalize_message_id(raw_mid)

    await asyncio.to_thread(
        persist_player_paid,
        signup_id=str(payload.signup_id),
        receipt_number=receipt.receipt_number,
    )
    await asyncio.to_thread(
        mark_receipt_number_used,
        game_id=str(payload.game_id),
        receipt_number=receipt.receipt_number,
        signup_id=str(payload.signup_id),
    )

    if chat_id is not None:
        await asyncio.to_thread(
            record_receipt_verification,
            chat_id=chat_id,
            player_id=str(player_id) if player_id else None,
            receipt_id=receipt.receipt_id,
            receipt_number=receipt.receipt_number,
            amount=float(receipt.amount),
            status="accepted",
            raw_text=receipt.raw_text or "",
        )

    if chat_id and message_id:
        from backend.core.telegram_gateway import telegram_gateway

        status_caption = VALID_RECEIPT_MESSAGE if evaluation.is_valid else INVALID_RECEIPT_MESSAGE
        updated = await telegram_gateway.mark_receipt_message_paid(
            chat_id=chat_id,
            message_id=message_id,
            tag=status_caption,
            evaluation=evaluation,
            player_name=player_name,
            paid_amount=receipt.amount,
            parsed=receipt,
        )
        if not updated:
            logger.warning(
                "mark_receipt_message_paid returned False for receipt=%s chat_id=%s message_id=%s",
                receipt.receipt_id,
                chat_id,
                message_id,
            )
    else:
        logger.info(
            "Skipping Telegram receipt message edit: missing chat_id=%s or message_id=%s for receipt_id=%s",
            chat_id,
            message_id,
            payload.receipt_id,
        )

    return MarkPaidResponse(
        ok=True,
        receipt_id=receipt.receipt_id,
        receipt_number=receipt.receipt_number,
        game_id=str(payload.game_id),
        signup_id=str(payload.signup_id),
        player_name=player_name,
        paid_amount=receipt.amount,
    )