from __future__ import annotations

import io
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
_TIME_OR_DATE_LIKE_RE = re.compile(
    r"^(?:\d{1,2}[:./-]\d{2}(?:[:./-]\d{2,4})?|\d{6})$"
)
_RECEIPT_LABEL_RE = re.compile(
    r"(?:№\s*квитанц\w*|квитанц\w*|чек|no\.?|ref|транзакц\w*|операц\w*|№)",
    re.IGNORECASE,
)
_RECEIPT_NUMBER_CANDIDATE_RE = re.compile(r"\b\d{10,24}\b")
_RECEIPT_ALNUM_RE = re.compile(r"\b[A-Za-z0-9-]{6,30}\b")


def _get_ocr_api_key() -> str:
    configured = getattr(settings, "ocr_space_api_key", None)
    if isinstance(configured, str) and configured.strip():
        return configured.strip()
    return os.getenv("OCR_SPACE_API_KEY", "").strip()


def _render_pdf_to_png_bytes(pdf_bytes: bytes, max_pages: int = 2) -> bytes | None:
    """Рендерит страницы PDF в PNG, если установлен pypdfium2."""
    try:
        import pypdfium2 as pdfium  # type: ignore[import-not-found]
    except ImportError:
        return None

    try:
        from PIL import Image  # type: ignore[import-not-found]
    except ImportError:
        Image = None  # type: ignore[assignment]

    pdf = None
    try:
        pdf = pdfium.PdfDocument(pdf_bytes)
        page_count = min(len(pdf), max_pages)
        if page_count <= 0:
            return None

        png_pages: list[bytes] = []
        for idx in range(page_count):
            page = pdf[idx]
            bitmap = page.render(scale=1.5)
            pil_image = bitmap.to_pil()
            buf = io.BytesIO()
            pil_image.save(buf, format="PNG", optimize=True)
            png_pages.append(buf.getvalue())

        if len(png_pages) == 1 or Image is None:
            return png_pages[0]

        images = [Image.open(io.BytesIO(raw)).convert("RGB") for raw in png_pages]
        total_width = max(img.width for img in images)
        total_height = sum(img.height for img in images)
        merged = Image.new("RGB", (total_width, total_height), color=(255, 255, 255))
        y_offset = 0
        for img in images:
            merged.paste(img, (0, y_offset))
            y_offset += img.height

        out = io.BytesIO()
        merged.save(out, format="PNG", optimize=True)
        return out.getvalue()
    except Exception as exc:
        logger.debug("PDF to PNG render skipped/failed: %s", exc)
        return None
    finally:
        if pdf is not None:
            pdf.close()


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


def _is_valid_alnum_receipt_code(candidate: str) -> bool:
    cleaned = candidate.strip("-")
    if len(cleaned) < 6:
        return False
    if _DATE_TOKEN_RE.match(cleaned) or _TIME_OR_DATE_LIKE_RE.match(cleaned):
        return False
    if cleaned.isdigit() and len(cleaned) < 10:
        return False
    return True


def _extract_receipt_number(text: str) -> str | None:
    if not text:
        return None

    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for idx, line in enumerate(lines):
        if not _RECEIPT_LABEL_RE.search(line):
            continue

        # 1. Ищем длинный цифровой номер на текущей строке или в ближайших строках ниже
        for lookahead in range(idx, min(idx + 8, len(lines))):
            candidate_line = lines[lookahead]
            if lookahead > idx and _RECEIPT_LABEL_RE.search(candidate_line):
                break
            num_match = _RECEIPT_NUMBER_CANDIDATE_RE.search(candidate_line)
            if num_match:
                return num_match.group(0)

        # 2. Фолбэк на буквенно-цифровой код после метки или на следующей строке
        tail = re.sub(
            r"(?:№\s*квитанц\w*|квитанц\w*|чек|no\.?|ref|транзакц\w*|операц\w*|№)\s*[:º#№|-]*",
            "",
            line,
            flags=re.IGNORECASE,
        ).replace("|", " ").strip()
        alnum_match = _RECEIPT_ALNUM_RE.search(tail)
        if alnum_match and _is_valid_alnum_receipt_code(alnum_match.group(0)):
            return alnum_match.group(0).strip("-")

        if idx + 1 < len(lines):
            next_line = lines[idx + 1].replace("|", " ").strip()
            next_alnum = _RECEIPT_ALNUM_RE.search(next_line)
            if next_alnum and _is_valid_alnum_receipt_code(next_alnum.group(0)):
                return next_alnum.group(0).strip("-")

    fallback_match = re.search(r"\b\d{12,20}\b", text)
    return fallback_match.group(0) if fallback_match else None


async def _post_ocr_space(
    *,
    api_key: str,
    file_bytes: bytes,
    file_name: str,
    content_type: str,
    ocr_engine: str,
) -> tuple[str, str | None]:
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.post(
            OCR_SPACE_API_URL,
            headers={"apikey": api_key},
            data={
                "language": "rus",
                "isOverlayRequired": "false",
                "detectOrientation": "true",
                "scale": "true",
                "OCREngine": ocr_engine,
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

    warning: str | None = None
    if isinstance(payload, dict) and payload.get("IsErroredOnProcessing"):
        err = payload.get("ErrorMessage")
        if isinstance(err, list):
            warning = "; ".join(str(item) for item in err if item)
        elif err:
            warning = str(err)
        else:
            warning = "Ошибка обработки чека в OCR.space"
        logger.warning("OCR.space reported error (engine=%s): %s", ocr_engine, warning)

    raw_text = ""
    parsed_results = payload.get("ParsedResults") if isinstance(payload, dict) else None
    if isinstance(parsed_results, list):
        chunks = [
            str(item.get("ParsedText") or "").strip()
            for item in parsed_results
            if isinstance(item, dict) and item.get("ParsedText")
        ]
        raw_text = "\n".join(chunks).strip()

    return raw_text, warning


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

    normalized_ct = (content_type or "").lower()
    is_pdf = normalized_ct == "application/pdf" or (file_name or "").lower().endswith(".pdf")

    payload_bytes = file_bytes
    payload_name = file_name or ("receipt.pdf" if is_pdf else "receipt.jpg")
    payload_ct = content_type or ("application/pdf" if is_pdf else "application/octet-stream")

    if is_pdf:
        rendered_png = _render_pdf_to_png_bytes(file_bytes)
        if rendered_png:
            payload_bytes = rendered_png
            base_name = re.sub(r"\.pdf$", "", payload_name, flags=re.IGNORECASE) or "receipt"
            payload_name = f"{base_name}.png"
            payload_ct = "image/png"

    ocr_warning: str | None = None
    raw_text = ""

    try:
        raw_text, warning_engine_2 = await _post_ocr_space(
            api_key=api_key,
            file_bytes=payload_bytes,
            file_name=payload_name,
            content_type=payload_ct,
            ocr_engine="2",
        )
        ocr_warning = warning_engine_2

        if not raw_text:
            text_engine_1, warning_engine_1 = await _post_ocr_space(
                api_key=api_key,
                file_bytes=payload_bytes,
                file_name=payload_name,
                content_type=payload_ct,
                ocr_engine="1",
            )
            if text_engine_1:
                raw_text = text_engine_1
                ocr_warning = warning_engine_1
            elif warning_engine_1:
                ocr_warning = warning_engine_1
    except Exception as exc:
        ocr_warning = str(exc).strip() or exc.__class__.__name__
        logger.warning("OCR.space request failed: %s", ocr_warning, exc_info=True)

    return {
        "raw_text": raw_text,
        "extracted_amount": _extract_receipt_amount(raw_text) if raw_text else None,
        "receipt_number": _extract_receipt_number(raw_text) if raw_text else None,
        "ocr_warning": ocr_warning,
    }
