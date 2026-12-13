from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import logging
import re
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from backend.app.core.config import settings
from backend.app.core.time import to_receipt_tz, utc_now

logger = logging.getLogger(__name__)

AMOUNT_PATTERN = re.compile(
    r"(?<!\d)(\d{1,3}(?:[\s\u00a0]\d{3})*(?:[.,]\d{1,2})?|\d{2,7}(?:[.,]\d{1,2})?)(?!\d)",
)
CURRENCY_CONTEXT_PATTERN = re.compile(
    r"(?:₸|kzt|тенге|сумма|итого|оплат\w*|перевод\w*)",
    re.IGNORECASE,
)
NON_RECEIPT_NUMBER_CONTEXT = re.compile(
    r"(?:иин|бин|сч[её]т|iban|карт\w*|тел\w*)",
    re.IGNORECASE,
)
RECEIPT_LABEL_PATTERN = re.compile(
    r"(?:квитанц\w*|чек|receipt|ref|транзакц\w*|операц\w*)",
    re.IGNORECASE,
)
RECEIPT_NUMBER_CANDIDATE_PATTERN = re.compile(r"\b\d{10,24}\b")
RECEIPT_NUMBER_PATTERNS = [
    re.compile(
        r"(?:квитанц\w*|чек|receipt|№|no\.?|#)\s*[:º#№|-]?\s*([A-Za-z0-9-]{4,36})",
        re.IGNORECASE,
    ),
]
DATE_TIME_PATTERNS = [
    re.compile(r"\b(\d{2}[./-]\d{2}[./-]\d{4})\s+(\d{2}:\d{2}(?::\d{2})?)\b"),
    re.compile(r"\b(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2}(?::\d{2})?)\b"),
]


def normalize_filename(file_name: str | None) -> str:
    if not file_name:
        return "receipt"
    base_name = file_name.replace("\\", "/").split("/")[-1].strip()
    cleaned = " ".join(base_name.split())
    return cleaned[:255] if cleaned else "receipt"


def resolve_receipt_tz():
    tz_name = getattr(settings, "receipt_timezone", None)
    if isinstance(tz_name, str) and tz_name.strip():
        try:
            return ZoneInfo(tz_name.strip())
        except ZoneInfoNotFoundError:
            logger.warning(
                "Unknown RECEIPT_TIMEZONE=%s, falling back to to_receipt_tz",
                tz_name,
            )
    return to_receipt_tz(utc_now()).tzinfo


def to_decimal_amount(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        cleaned = str(value).replace("\u00a0", "").replace(" ", "").replace(",", ".").strip()
        dec = Decimal(cleaned)
    except (InvalidOperation, ValueError, TypeError):
        return None
    if not dec.is_finite() or dec <= 0:
        return None
    return dec.quantize(Decimal("0.01"))


def to_utc_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)
    if isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc)
    return None


def parse_amount(text_blob: str) -> float | None:
    if not text_blob:
        return None

    contextual_candidates: list[float] = []
    all_candidates: list[float] = []

    for line in text_blob.splitlines():
        clean_line = line.strip()
        if not clean_line:
            continue
        has_currency = bool(CURRENCY_CONTEXT_PATTERN.search(clean_line))
        for match in AMOUNT_PATTERN.finditer(clean_line):
            raw_num = match.group(1)
            normalized = raw_num.replace("\u00a0", "").replace(" ", "").replace(",", ".")
            try:
                val = float(normalized)
            except ValueError:
                continue
            if 50.0 <= val <= 5_000_000.0:
                rounded = round(val, 2)
                all_candidates.append(rounded)
                if has_currency:
                    contextual_candidates.append(rounded)

    if contextual_candidates:
        return max(contextual_candidates)
    return max(all_candidates) if all_candidates else None


def extract_receipt_number(text_blob: str) -> str | None:
    if not text_blob:
        return None

    lines = [line.strip() for line in text_blob.splitlines() if line.strip()]
    for idx, line in enumerate(lines):
        if not RECEIPT_LABEL_PATTERN.search(line):
            continue
        for lookahead in range(idx, min(idx + 8, len(lines))):
            candidate_line = lines[lookahead]
            if lookahead > idx and RECEIPT_LABEL_PATTERN.search(candidate_line):
                break
            match = RECEIPT_NUMBER_CANDIDATE_PATTERN.search(candidate_line)
            if match:
                return match.group(0)

    for pattern in RECEIPT_NUMBER_PATTERNS:
        match = pattern.search(text_blob)
        if match:
            return match.group(1).strip()

    for line in lines:
        if NON_RECEIPT_NUMBER_CONTEXT.search(line):
            continue
        fallback_match = re.search(r"\b\d{12,20}\b", line)
        if fallback_match:
            return fallback_match.group(0)

    return None


def parse_paid_at(text_blob: str) -> datetime | None:
    if not text_blob:
        return None
    receipt_tz = resolve_receipt_tz()
    for pattern in DATE_TIME_PATTERNS:
        match = pattern.search(text_blob)
        if not match:
            continue
        date_part, time_part = match.group(1), match.group(2)
        for fmt in (
            "%d.%m.%Y %H:%M:%S",
            "%d.%m.%Y %H:%M",
            "%d/%m/%Y %H:%M:%S",
            "%d/%m/%Y %H:%M",
            "%d-%m-%Y %H:%M:%S",
            "%d-%m-%Y %H:%M",
            "%Y-%m-%d %H:%M:%S",
            "%Y-%m-%d %H:%M",
        ):
            try:
                naive_dt = datetime.strptime(f"{date_part} {time_part}", fmt)
            except ValueError:
                continue
            if receipt_tz is not None:
                return naive_dt.replace(tzinfo=receipt_tz).astimezone(timezone.utc)
            return naive_dt.replace(tzinfo=timezone.utc)
    return None


def match_recipient(
    text_blob: str,
    expected_recipient: str | None,
) -> tuple[str | None, bool]:
    if not expected_recipient:
        return None, True

    normalized_text = " ".join(text_blob.lower().split())
    tokens = [
        tok.lower()
        for tok in re.findall(r"[а-яА-ЯёЁa-zA-Z0-9]{3,}", expected_recipient)
    ]
    if not tokens:
        return expected_recipient, True

    matched = any(tok in normalized_text for tok in tokens)
    detected = expected_recipient if matched else None
    return detected, matched
