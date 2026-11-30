from __future__ import annotations

from backend.modules.payments.ocr import (
    extract_text_from_image_bytes,
    extract_text_from_pdf_bytes,
    ocr_image_via_ocr_space,
    ocr_pdf_via_ocr_space,
)
from backend.modules.payments.parser import (
    ALMATY_TZ,
    is_recipient_match,
    parse_receipt_text,
    to_almaty,
)
from backend.modules.payments.repository import load_active_games_with_signups
from backend.modules.payments.router import process_receipt_payload, router
from backend.modules.payments.schemas import (
    EligibleGameCard,
    MarkPaidRequest,
    MarkPaidResponse,
    ParsedReceipt,
    ReceiptEvaluationResponse,
    ReceiptUploadRequest,
    ReceiptUploadResponse,
    UnpaidPlayerItem,
    ValidationCode,
    ValidationIssue,
)
from backend.modules.payments.validator import evaluate_receipt_against_games

__all__ = [
    "ALMATY_TZ",
    "EligibleGameCard",
    "MarkPaidRequest",
    "MarkPaidResponse",
    "ParsedReceipt",
    "ReceiptEvaluationResponse",
    "ReceiptUploadRequest",
    "ReceiptUploadResponse",
    "UnpaidPlayerItem",
    "ValidationCode",
    "ValidationIssue",
    "evaluate_receipt_against_games",
    "extract_text_from_image_bytes",
    "extract_text_from_pdf_bytes",
    "is_recipient_match",
    "load_active_games_with_signups",
    "ocr_image_via_ocr_space",
    "ocr_pdf_via_ocr_space",
    "parse_receipt_text",
    "process_receipt_payload",
    "router",
    "to_almaty",
]