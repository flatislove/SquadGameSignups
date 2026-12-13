from __future__ import annotations

import io
import logging
import re

from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from backend.app.core.errors import AppError
from backend.app.domains.finance.receipt_ocr import _run_ocr_space
from backend.app.domains.finance.receipt_parser import extract_receipt_number, parse_amount

logger = logging.getLogger(__name__)

MAX_RECEIPT_FILE_BYTES = 10 * 1024 * 1024
ALLOWED_CONTENT_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
}


def has_pdf_extension(file_name: str) -> bool:
    return bool(re.search(r"\.pdf$", (file_name or "").strip(), flags=re.IGNORECASE))


def validate_upload_payload(
    *,
    raw_bytes: bytes,
    content_type: str,
) -> tuple[str, int]:
    file_size = len(raw_bytes)
    if file_size == 0:
        raise AppError("EMPTY_FILE", "Receipt file is empty", status_code=422)
    if file_size > MAX_RECEIPT_FILE_BYTES:
        raise AppError(
            "FILE_TOO_LARGE",
            f"Receipt file exceeds maximum size of {MAX_RECEIPT_FILE_BYTES // (1024 * 1024)} MB",
            status_code=413,
        )

    normalized_ct = (content_type or "").lower().split(";", 1)[0].strip()
    if normalized_ct not in ALLOWED_CONTENT_TYPES:
        raise AppError(
            "UNSUPPORTED_MEDIA_TYPE",
            "Unsupported receipt file format",
            status_code=415,
        )
    return normalized_ct, file_size


def validate_pdf_bytes(raw_bytes: bytes) -> None:
    if not raw_bytes.startswith(b"%PDF-"):
        raise AppError(
            "INVALID_PDF",
            "Uploaded PDF file is corrupted or invalid",
            status_code=422,
        )


def extract_pdf_text(raw_bytes: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(raw_bytes))
        pages_text = [(page.extract_text() or "").strip() for page in reader.pages]
        return "\n".join(t for t in pages_text if t)
    except (PdfReadError, ValueError, OSError) as exc:
        logger.warning("Failed to parse PDF receipt: %s", exc)
        return ""


def validate_image_bytes(raw_bytes: bytes) -> None:
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        logger.warning("Invalid image bytes for OCR: %s", exc)
        raise AppError(
            "INVALID_IMAGE",
            "Uploaded image file is corrupted or invalid",
            status_code=422,
        ) from exc


async def ocr_image(
    raw_bytes: bytes,
    content_type: str,
    file_name: str = "receipt",
) -> tuple[str, str | None, float | None, str | None]:
    validate_image_bytes(raw_bytes)
    ocr_result = await _run_ocr_space(
        file_bytes=raw_bytes,
        file_name=file_name,
        content_type=content_type,
    )
    raw_text = str(ocr_result.get("raw_text") or "").strip()
    ocr_warning = ocr_result.get("ocr_warning")
    extracted_amount = ocr_result.get("extracted_amount")
    receipt_number = ocr_result.get("receipt_number")
    return (
        raw_text,
        str(ocr_warning).strip() if ocr_warning else None,
        float(extracted_amount) if isinstance(extracted_amount, (int, float)) else None,
        str(receipt_number).strip() if receipt_number else None,
    )


async def extract_text_with_pdf_ocr_fallback(
    *,
    raw_bytes: bytes,
    file_name: str,
    content_type: str,
) -> tuple[str, str | None, float | None, str | None]:
    if content_type == "application/pdf" or has_pdf_extension(file_name):
        validate_pdf_bytes(raw_bytes)
        pdf_text = extract_pdf_text(raw_bytes)
        if pdf_text.strip():
            return (
                pdf_text.strip(),
                None,
                parse_amount(pdf_text),
                extract_receipt_number(pdf_text),
            )

        ocr_result = await _run_ocr_space(
            file_bytes=raw_bytes,
            file_name=file_name,
            content_type="application/pdf",
        )
        ocr_text = str(ocr_result.get("raw_text") or "").strip()
        ocr_warning = ocr_result.get("ocr_warning")
        ocr_amount = ocr_result.get("extracted_amount")
        ocr_number = ocr_result.get("receipt_number")
        return (
            ocr_text,
            str(ocr_warning).strip() if ocr_warning else None,
            float(ocr_amount) if isinstance(ocr_amount, (int, float)) else None,
            str(ocr_number).strip() if ocr_number else None,
        )

    return await ocr_image(
        raw_bytes,
        content_type,
        file_name=file_name,
    )
