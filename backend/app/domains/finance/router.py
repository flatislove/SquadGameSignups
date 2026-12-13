import os
import re
from typing import Any

import httpx

from backend.app.core.config import settings

OCR_SPACE_API_URL = "https://api.ocr.space/parse/image"


def _get_ocr_api_key() -> str:
    configured = getattr(settings, "ocr_space_api_key", None)
    if isinstance(configured, str) and configured.strip():
        return configured.strip()
    return os.getenv("OCR_SPACE_API_KEY", "").strip()


def _extract_receipt_amount(text: str) -> float | None:
    matches = re.findall(
        r"(?<!\d)(\d{1,3}(?:[\s\u00a0]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?!\d)",
        text,
    )
    amounts: list[float] = []
    for raw in matches:
        normalized = raw.replace(" ", "").replace("\u00a0", "").replace(",", ".")
        try:
            value = float(normalized)
            if 10.0 <= value <= 5_000_000.0:
                amounts.append(value)
        except ValueError:
            continue
    return max(amounts) if amounts else None


def _extract_receipt_number(text: str) -> str | None:
    match = re.search(
        r"(?:чек|№|no\.?|ref|транзакц\w*|операц\w*)\s*[:#№-]?\s*([A-Za-z0-9-]{3,24})",
        text,
        flags=re.IGNORECASE,
    )
    return match.group(1) if match else None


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

        if payload.get("IsErroredOnProcessing"):
            err = payload.get("ErrorMessage")
            if isinstance(err, list):
                ocr_warning = "; ".join(str(item) for item in err if item)
            elif err:
                ocr_warning = str(err)
            else:
                ocr_warning = "Ошибка обработки чека в OCR.space"

        parsed_results = payload.get("ParsedResults")
        if isinstance(parsed_results, list):
            chunks = [
                str(item.get("ParsedText") or "").strip()
                for item in parsed_results
                if isinstance(item, dict) and item.get("ParsedText")
            ]
            raw_text = "\n".join(chunks).strip()
    except Exception as exc:
        ocr_warning = str(exc)

    return {
        "raw_text": raw_text,
        "extracted_amount": _extract_receipt_amount(raw_text) if raw_text else None,
        "receipt_number": _extract_receipt_number(raw_text) if raw_text else None,
        "ocr_warning": ocr_warning,
    }
