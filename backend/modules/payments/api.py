from __future__ import annotations

import inspect
import logging
from fastapi import HTTPException
from pydantic import BaseModel

from backend.core.config import settings
from backend.modules.payments.router import (
    EligibleGamesRequest,
    MarkPaidPayload,
    ReceiptInputPayload,
    _decode_base64_field,
    build_receipt_page_url,
    get_eligible_games_for_receipt,
    get_receipt_evaluation,
    mark_player_paid,
    process_receipt_payload,
    router,
    upload_receipt,
)
from backend.modules.payments.schemas import ReceiptEvaluationResponse
from backend.modules.payments.validator import INVALID_RECEIPT_MESSAGE, VALID_RECEIPT_MESSAGE

logger = logging.getLogger(__name__)

__all__ = [
    "router",
    "EligibleGamesRequest",
    "MarkPaidPayload",
    "ReceiptInputPayload",
    "build_receipt_page_url",
    "get_eligible_games_for_receipt",
    "get_receipt_evaluation",
    "mark_player_paid",
    "process_receipt_payload",
    "upload_receipt",
]


class BotReceiptIngestRequest(BaseModel):
    receipt_id: str | None = None
    raw_text: str | None = None
    pdf_base64: str | None = None
    image_base64: str | None = None
    user_id: str | None = None
    chat_id: int | str | None = None
    message_id: int | str | None = None


class BotReceiptIngestResponse(BaseModel):
    receipt_id: str
    tag: str
    button_text: str
    button_url: str | None = None
    evaluation: ReceiptEvaluationResponse


def _sanitize_evaluation(evaluation: object) -> ReceiptEvaluationResponse:
    if isinstance(evaluation, ReceiptEvaluationResponse):
        is_valid = bool(evaluation.is_valid)
        eligible_games = list(evaluation.eligible_games or [])
    else:
        is_valid = bool(getattr(evaluation, "is_valid", False))
        eligible_games = list(getattr(evaluation, "eligible_games", []) or [])

    return ReceiptEvaluationResponse(
        is_valid=is_valid,
        summary_message=VALID_RECEIPT_MESSAGE if is_valid else INVALID_RECEIPT_MESSAGE,
        errors=[],
        eligible_games=eligible_games,
    )


def _check_upload_size(data: bytes, field_name: str) -> None:
    max_mb = int(getattr(settings, "MAX_UPLOAD_MB", 10) or 10)
    max_bytes = max(1, max_mb) * 1024 * 1024
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"Превышен максимальный размер {field_name} ({max_mb} МБ)",
        )


def _call_process_receipt_payload(
    raw_text: str | None,
    pdf_bytes: bytes | None,
    image_bytes: bytes | None,
    payload: BotReceiptIngestRequest,
):
    kwargs: dict[str, object] = {
        "raw_text": raw_text,
        "pdf_bytes": pdf_bytes,
        "image_bytes": image_bytes,
    }
    try:
        params = inspect.signature(process_receipt_payload).parameters
    except (TypeError, ValueError):
        params = {}

    if "receipt_id" in params and payload.receipt_id:
        kwargs["receipt_id"] = payload.receipt_id.strip()
    if "chat_id" in params and payload.chat_id is not None:
        kwargs["chat_id"] = payload.chat_id
    if "message_id" in params and payload.message_id is not None:
        kwargs["message_id"] = payload.message_id
    if "user_id" in params and payload.user_id:
        kwargs["user_id"] = payload.user_id.strip()

    return process_receipt_payload(**kwargs)


@router.post("/ingest", response_model=BotReceiptIngestResponse)
def ingest_receipt_from_bot(payload: BotReceiptIngestRequest) -> BotReceiptIngestResponse:
    pdf_bytes: bytes | None = None
    image_bytes: bytes | None = None

    if payload.pdf_base64:
        try:
            pdf_bytes = _decode_base64_field(payload.pdf_base64, "pdf_base64")
        except HTTPException as exc:
            raise HTTPException(
                status_code=400,
                detail="Некорректный base64 PDF-файла",
            ) from exc
        _check_upload_size(pdf_bytes, "PDF-файла")

    if payload.image_base64:
        try:
            image_bytes = _decode_base64_field(payload.image_base64, "image_base64")
        except HTTPException as exc:
            raise HTTPException(
                status_code=400,
                detail="Некорректный base64 изображения",
            ) from exc
        _check_upload_size(image_bytes, "изображения")

    raw_text = payload.raw_text.strip() if isinstance(payload.raw_text, str) else None
    if raw_text == "":
        raw_text = None

    if raw_text is None and pdf_bytes is None and image_bytes is None:
        raise HTTPException(
            status_code=400,
            detail="Не переданы данные чека (текст, PDF или изображение)",
        )

    res = _call_process_receipt_payload(
        raw_text=raw_text,
        pdf_bytes=pdf_bytes,
        image_bytes=image_bytes,
        payload=payload,
    )

    button_url = res.button_url
    if button_url is None and res.receipt_id:
        try:
            button_url = build_receipt_page_url(
                res.receipt_id,
                chat_id=payload.chat_id,
                message_id=payload.message_id,
            )
        except Exception as exc:
            logger.debug("Could not build fallback receipt button_url: %s", exc)

    return BotReceiptIngestResponse(
        receipt_id=res.receipt_id,
        tag=res.tag,
        button_text=res.button_text,
        button_url=button_url,
        evaluation=_sanitize_evaluation(res.evaluation),
    )