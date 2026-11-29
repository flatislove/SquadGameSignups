from __future__ import annotations

import base64
import logging
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, HTTPException

from backend.core.config import settings
from backend.modules.payments.ocr import (
    extract_text_from_image_bytes,
    extract_text_from_pdf_bytes,
)
from backend.modules.payments.parser import parse_receipt_text
from backend.modules.payments.repository import (
    get_parsed_receipt,
    load_active_games_with_signups,
    mark_receipt_number_used,
    persist_player_paid,
    save_parsed_receipt,
)
from backend.modules.payments.schemas import (
    MarkPaidRequest,
    MarkPaidResponse,
    ReceiptEvaluationResponse,
    ReceiptUploadRequest,
    ReceiptUploadResponse,
)
from backend.modules.payments.validator import evaluate_receipt_against_games

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/receipts", tags=["receipts"])


def _decode_base64_field(value: str | None, field_name: str) -> bytes | None:
    if not value:
        return None
    clean = value.strip()
    if "," in clean and clean.startswith("data:"):
        clean = clean.split(",", 1)[1]
    try:
        return base64.b64decode(clean, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Некорректный base64 для поля {field_name}") from exc


def build_receipt_page_url(receipt_id: str, base_webapp_url: str = "") -> str | None:
    if not receipt_id:
        return None
    bot_username = (getattr(settings, "BOT_USERNAME", "") or "squad_game_signups_bot").lstrip("@")
    return f"https://t.me/{bot_username}?startapp=receipt_{quote(receipt_id)}"


def process_receipt_payload(
    raw_text: str | None = None,
    pdf_bytes: bytes | None = None,
    image_bytes: bytes | None = None,
    webapp_base_url: str = "",
) -> ReceiptUploadResponse:
    text = (raw_text or "").strip()
    if not text and pdf_bytes:
        text = extract_text_from_pdf_bytes(pdf_bytes)
    if not text and image_bytes:
        text = extract_text_from_image_bytes(image_bytes)

    receipt_id = uuid4().hex
    logger.info("Receipt %s extracted text length=%d:\n%s", receipt_id, len(text), text)

    parsed = parse_receipt_text(receipt_id=receipt_id, raw_text=text)
    save_parsed_receipt(parsed)

    games, used_by_game = load_active_games_with_signups()
    evaluation = evaluate_receipt_against_games(
        receipt=parsed,
        games=games,
        used_numbers_by_game=used_by_game,
    )

    tag = "#чек_валиден" if evaluation.is_valid else "#чек_ошибка"
    button_text = "Открыть чек" if evaluation.is_valid else "Посмотреть причины"
    button_url = build_receipt_page_url(receipt_id=receipt_id, base_webapp_url=webapp_base_url)

    return ReceiptUploadResponse(
        receipt_id=receipt_id,
        tag=tag,
        button_text=button_text,
        button_url=button_url,
        evaluation=evaluation,
    )


@router.post("/upload", response_model=ReceiptUploadResponse)
def upload_receipt(payload: ReceiptUploadRequest) -> ReceiptUploadResponse:
    pdf_bytes = _decode_base64_field(payload.pdf_base64, "pdf_base64")
    image_bytes = _decode_base64_field(payload.image_base64, "image_base64")

    return process_receipt_payload(
        raw_text=payload.raw_text,
        pdf_bytes=pdf_bytes,
        image_bytes=image_bytes,
        webapp_base_url=payload.webapp_base_url,
    )


@router.get("/{receipt_id}", response_model=ReceiptEvaluationResponse)
def get_receipt_evaluation(receipt_id: str) -> ReceiptEvaluationResponse:
    receipt = get_parsed_receipt(receipt_id)
    if not receipt:
        raise HTTPException(status_code=404, detail="Чек не найден")

    games, used_by_game = load_active_games_with_signups()
    return evaluate_receipt_against_games(
        receipt=receipt,
        games=games,
        used_numbers_by_game=used_by_game,
    )


@router.post("/mark-paid", response_model=MarkPaidResponse)
def mark_player_paid(payload: MarkPaidRequest) -> MarkPaidResponse:
    receipt = get_parsed_receipt(payload.receipt_id)
    if not receipt:
        raise HTTPException(status_code=404, detail="Чек не найден")

    games, used_by_game = load_active_games_with_signups()
    game = next((g for g in games if str(g["id"]) == str(payload.game_id)), None)
    if not game:
        raise HTTPException(status_code=404, detail="Игра не найдена")

    evaluation = evaluate_receipt_against_games(
        receipt=receipt,
        games=[game],
        used_numbers_by_game=used_by_game,
    )
    if not evaluation.is_valid or not evaluation.eligible_games:
        reasons = "; ".join(e.message for e in evaluation.errors) or "Чек не прошёл валидацию"
        raise HTTPException(status_code=400, detail=reasons)

    target_signup = next(
        (s for s in game.get("signups", []) if str(s.get("signup_id")) == str(payload.signup_id)),
        None,
    )
    if not target_signup:
        raise HTTPException(status_code=404, detail="Участник не найден в записи на игру")
    if target_signup.get("is_paid"):
        raise HTTPException(status_code=400, detail="Оплата этому участнику уже проставлена")

    assert receipt.receipt_number is not None
    assert receipt.amount is not None

    persist_player_paid(signup_id=str(payload.signup_id), receipt_number=receipt.receipt_number)
    mark_receipt_number_used(game_id=str(payload.game_id), receipt_number=receipt.receipt_number)

    return MarkPaidResponse(
        ok=True,
        receipt_id=receipt.receipt_id,
        receipt_number=receipt.receipt_number,
        game_id=str(payload.game_id),
        signup_id=str(payload.signup_id),
        player_name=str(target_signup.get("name") or f"Участник {payload.signup_id}"),
        paid_amount=receipt.amount,
    )