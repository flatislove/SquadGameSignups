import logging
import os
import re
from typing import Any

import httpx

from backend.app.core.config import settings

logger = logging.getLogger(__name__)

OCR_SPACE_API_URL = "https://api.ocr.space/parse/image"

_CURRENCY_OR_TOTAL_RE = re.compile(
    r"(?:итого|сумма|к\s+оплате|оплачено|перевод|₸|kzt|тг|тенге)",
    re.IGNORECASE,
)
_DATE_TOKEN_RE = re.compile(
    r"^(?:\d{2}[./-]\d{2}(?:[./-]\d{2,4})?|\d{4}[./-]\d{2}[./-]\d{2})$"
)


def _get_ocr_api_key() -> str:
    configured = getattr(settings, "ocr_space_api_key", None)
    if isinstance(configured, str) and configured.strip():
        return configured.strip()
    return os.getenv("OCR_SPACE_API_KEY", "").strip()


def _extract_receipt_amount(text: str) -> float | None:
    if not text:
        return None

    prioritized: list[float] = []
    fallback: list[float] = []

    for line in text.splitlines():
        line_clean = line.strip()
        if not line_clean:
            continue
        has_context = bool(_CURRENCY_OR_TOTAL_RE.search(line_clean))

        for match in re.finditer(
            r"(?<!\d)(\d{1,3}(?:[\s\u00a0]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?!\d)",
            line_clean,
        ):
            raw = match.group(1)
            # Отсекаем токены, которые выглядят как даты (например, 13.12.2026)
            start, end = match.span(1)
            prev_ch = line_clean[start - 1] if start > 0 else ""
            next_ch = line_clean[end] if end < len(line_clean) else ""
            if prev_ch in "./-" or next_ch in "./-":
                continue
            if _DATE_TOKEN_RE.match(raw.strip()):
                continue

            normalized = raw.replace(" ", "").replace("\u00a0", "").replace(",", ".")
            try:
                value = round(float(normalized), 2)
            except ValueError:
                continue

            if 10.0 <= value <= 5_000_000.0:
                if has_context:
                    prioritized.append(value)
                else:
                    fallback.append(value)

    if prioritized:
        return max(prioritized)
    return max(fallback) if fallback else None


def _extract_receipt_number(text: str) -> str | None:
    if not text:
        return None
    match = re.search(
        r"(?:чек|№|no\.?|ref|транзакц\w*|операц\w*)\s*[:#№-]?\s*([A-Za-z0-9][A-Za-z0-9\s-]{2,26})",
        text,
        flags=re.IGNORECASE,
    )
    if not match:
        return None
    candidate = re.sub(r"\s+", "", match.group(1)).strip("-")
    return candidate if len(candidate) >= 3 else None


async def _run_ocr_space(
    file_bytes: bytes,
    file_name: str,
    content_type: str,
) -> dict[str, Any]:
    api_key = _get_ocr_api_key()
    if not api_key:
        return {
            "raw_text": "",
            "extracted_amount": None,
            "receipt_number": None,
            "ocr_warning": "OCR_SPACE_API_KEY не задан",
        }

    ocr_warning: str | None = None
    raw_text = ""

    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            response = await client.post(
                OCR_SPACE_API_URL,
                headers={"apikey": api_key},
                data={
                    "language": "rus",
                    "isOverlayRequired": "false",
                    "detectOrientation": "true",
                    "scale": "true",
                    "OCREngine": "2",
                },
                files={
                    "file": (
                        file_name or "receipt.jpg",
                        file_bytes,
                        content_type or "application/octet-stream",
                    )
                },
            )
            response.raise_for_status()
            payload = response.json()

        if isinstance(payload, dict) and payload.get("IsErroredOnProcessing"):
            err = payload.get("ErrorMessage")
            if isinstance(err, list):
                ocr_warning = "; ".join(str(item) for item in err if item)
            elif err:
                ocr_warning = str(err)
            else:
                ocr_warning = "Ошибка обработки чека в OCR.space"
            logger.warning("OCR.space reported error: %s", ocr_warning)

        parsed_results = payload.get("ParsedResults") if isinstance(payload, dict) else None
        if isinstance(parsed_results, list):
            chunks = [
                str(item.get("ParsedText") or "").strip()
                for item in parsed_results
                if isinstance(item, dict) and item.get("ParsedText")
            ]
            raw_text = "\n".join(chunks).strip()
    except Exception as exc:
        ocr_warning = str(exc).strip() or exc.__class__.__name__
        logger.warning("OCR.space request failed: %s", ocr_warning, exc_info=True)

    return {
        "raw_text": raw_text,
        "extracted_amount": _extract_receipt_amount(raw_text) if raw_text else None,
        "receipt_number": _extract_receipt_number(raw_text) if raw_text else None,
        "ocr_warning": ocr_warning,
    }
