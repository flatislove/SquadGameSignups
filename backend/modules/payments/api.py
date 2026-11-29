from __future__ import annotations

from fastapi import HTTPException
from pydantic import BaseModel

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

    if payload.image_base64:
        try:
            image_bytes = _decode_base64_field(payload.image_base64, "image_base64")
        except HTTPException as exc:
            raise HTTPException(
                status_code=400,
                detail="Некорректный base64 изображения",
            ) from exc

    raw_text = payload.raw_text.strip() if isinstance(payload.raw_text, str) else None
    if not raw_text and pdf_bytes is None and image_bytes is None:
        raise HTTPException(
            status_code=400,
            detail="Не переданы данные чека (текст, PDF или изображение)",
        )

    res = process_receipt_payload(
        raw_text=raw_text,
        pdf_bytes=pdf_bytes,
        image_bytes=image_bytes,
    )

    return BotReceiptIngestResponse(
        receipt_id=res.receipt_id,
        tag=res.tag,
        button_text=res.button_text,
        button_url=res.button_url,
        evaluation=_sanitize_evaluation(res.evaluation),
    )