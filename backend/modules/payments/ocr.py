from __future__ import annotations

import io
import logging
import httpx

from backend.core.config import settings

try:
    from PIL import Image, ImageOps
    import pytesseract

    HAS_OCR = True
except ImportError:
    Image = None  # type: ignore[assignment]
    ImageOps = None  # type: ignore[assignment]
    pytesseract = None  # type: ignore[assignment]
    HAS_OCR = False

logger = logging.getLogger(__name__)

OCR_SPACE_URL = "https://api.ocr.space/Parse/Image"
OCR_SPACE_TIMEOUT_SECONDS = 30.0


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

        if payload.get("IsErroredOnProcessing"):
            logger.warning("OCR.space returned processing error: %s", payload.get("ErrorMessage"))
            return ""

        parsed_results = payload.get("ParsedResults") or []
        return "\n".join(
            (item.get("ParsedText") or "").strip()
            for item in parsed_results
            if (item.get("ParsedText") or "").strip()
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


def extract_text_from_image_bytes(image_bytes: bytes) -> str:
    if not image_bytes:
        return ""

    if HAS_OCR and Image is not None and ImageOps is not None and pytesseract is not None:
        try:
            img = Image.open(io.BytesIO(image_bytes))
            img = ImageOps.exif_transpose(img).convert("L")

            w, h = img.size
            if max(w, h) < 1600:
                scale = 1600 / max(w, h)
                img = img.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)

            img = ImageOps.autocontrast(img, cutoff=1)
            text = pytesseract.image_to_string(img, lang="rus+eng", config="--oem 3 --psm 6")
            if (text or "").strip():
                return text.strip()
        except Exception as exc:
            logger.debug("Local Tesseract OCR failed: %s", exc)

    return ocr_image_via_ocr_space(image_bytes)