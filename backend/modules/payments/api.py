from __future__ import annotations

import base64
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from backend.modules.payments.router import (
    EligibleGamesRequest,
    MarkPaidPayload,
    ReceiptInputPayload,
    build_receipt_page_url,
    get_eligible_games_for_receipt,
    get_receipt_evaluation,
    mark_player_paid,
    process_receipt_payload,
    router,
    upload_receipt,
)
from backend.modules.payments.schemas import ReceiptEvaluationResponse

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


@router.post("/ingest", response_model=BotReceiptIngestResponse)
def ingest_receipt_from_bot(payload: BotReceiptIngestRequest) -> BotReceiptIngestResponse:
    pdf_bytes = None
    image_bytes = None

    if payload.pdf_base64:
        try:
            clean = payload.pdf_base64.strip()
            if "," in clean and clean.startswith("data:"):
                clean = clean.split(",", 1)[1]
            pdf_bytes = base64.b64decode(clean, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Некорректный base64 PDF-файла") from exc

    if payload.image_base64:
        try:
            clean = payload.image_base64.strip()
            if "," in clean and clean.startswith("data:"):
                clean = clean.split(",", 1)[1]
            image_bytes = base64.b64decode(clean, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Некорректный base64 изображения") from exc

    res = process_receipt_payload(
        raw_text=payload.raw_text,
        pdf_bytes=pdf_bytes,
        image_bytes=image_bytes,
    )
    return BotReceiptIngestResponse(
        receipt_id=res.receipt_id,
        tag=res.tag,
        button_text=res.button_text,
        button_url=res.button_url,
        evaluation=res.evaluation,
    )