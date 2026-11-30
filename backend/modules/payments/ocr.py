from __future__ import annotations

import io
import logging
from typing import Any
import httpx

from backend.core.config import settings

try:
    from PIL import Image, ImageOps
    import pytesseract

    if hasattr(Image, "MAX_IMAGE_PIXELS"):
        Image.MAX_IMAGE_PIXELS = 25_000_000
    HAS_OCR = True
except ImportError:
    Image = None  # type: ignore[assignment]
    ImageOps = None  # type: ignore[assignment]
    pytesseract = None  # type: ignore[assignment]
    HAS_OCR = False

logger = logging.getLogger(__name__)

OCR_SPACE_URL = "https://api.ocr.space/Parse/Image"
OCR_SPACE_TIMEOUT_SECONDS = 30.0
MIN_USEFUL_OCR_CHARS = 5


def _format_ocr_error(raw_error: Any) -> str:
    if raw_error is None:
        return "unknown error"
    if isinstance(raw_error, (list, tuple)):
        return "; ".join(str(item).strip() for item in raw_error if str(item).strip()) or "unknown error"
    return str(raw_error).strip() or "unknown error"


def _post_ocr_space(files: dict, extra_data: dict) -> str:
    api_key = (getattr(settings, "OCR_SPACE_API_KEY", "") or "").strip()
    if not api_key:
        logger.warning("OCR_SPACE_API_KEY is not set; skipping OCR.space request")
        return ""

    try:
        with httpx.Client(timeout=OCR_SPACE_TIMEOUT_SECONDS) as client:
            resp = client.post(
                OCR_SPACE_URL,
                data={"apikey": api_key, **extra_data},
                files=files,
            )
            resp.raise_for_status()
            payload = resp.json()

        if not isinstance(payload, dict):
            logger.warning("OCR.space returned non-dict JSON payload")
            return ""

        if payload.get("IsErroredOnProcessing"):
            logger.warning(
                "OCR.space returned processing error: %s",
                _format_ocr_error(payload.get("ErrorMessage")),
            )
            return ""

        parsed_results = payload.get("ParsedResults") or []
        return "\n".join(
            (item.get("ParsedText") or "").strip()
            for item in parsed_results
            if isinstance(item, dict) and (item.get("ParsedText") or "").strip()
        ).strip()
    except Exception as exc:
        logger.warning("OCR.space request failed: %s", exc)
        return ""


def ocr_pdf_via_ocr_space(pdf_bytes: bytes, language: str = "rus") -> str:
    if not pdf_bytes:
        return ""
    return _post_ocr_space(
        files={"file": ("receipt.pdf", pdf_bytes, "application/pdf")},
        extra_data={
            "language": language,
            "isOverlayRequired": "false",
            "filetype": "PDF",
        },
    )


def ocr_image_via_ocr_space(image_bytes: bytes, language: str = "rus") -> str:
    if not image_bytes:
        return ""
    return _post_ocr_space(
        files={"file": ("receipt.png", image_bytes, "image/png")},
        extra_data={
            "language": language,
            "isOverlayRequired": "false",
        },
    )


def extract_text_from_pdf_bytes(pdf_bytes: bytes) -> str:
    if not pdf_bytes:
        return ""

    try:
        from pypdf import PdfReader  # type: ignore

        reader = PdfReader(io.BytesIO(pdf_bytes))
        pages_text = [page.extract_text() or "" for page in reader.pages]
        joined = "\n".join(pages_text).strip()
        if joined:
            return joined
    except Exception as exc:
        logger.debug("pypdf extraction failed or unavailable: %s", exc)

    return ocr_pdf_via_ocr_space(pdf_bytes)


def _run_local_tesseract(image_bytes: bytes) -> str:
    if not (HAS_OCR and Image is not None and ImageOps is not None and pytesseract is not None):
        return ""

    try:
        with Image.open(io.BytesIO(image_bytes)) as raw_img:
            img = ImageOps.exif_transpose(raw_img).convert("L")

            w, h = img.size
            if max(w, h) < 1600:
                scale = 1600 / max(w, h)
                img = img.resize(
                    (max(1, int(w * scale)), max(1, int(h * scale))),
                    Image.Resampling.LANCZOS,
                )

            img = ImageOps.autocontrast(img, cutoff=1)
            text = pytesseract.image_to_string(img, lang="rus+eng", config="--oem 3 --psm 6")
            return (text or "").strip()
    except Exception as exc:
        logger.debug("Local Tesseract OCR failed: %s", exc)
        return ""


def extract_text_from_image_bytes(image_bytes: bytes) -> str:
    if not image_bytes:
        return ""

    local_text = _run_local_tesseract(image_bytes)
    if len(local_text) >= MIN_USEFUL_OCR_CHARS:
        return local_text

    remote_text = ocr_image_via_ocr_space(image_bytes)
    if remote_text:
        return remote_text

    return local_text