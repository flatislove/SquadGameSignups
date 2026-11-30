from __future__ import annotations

from datetime import datetime
import re
from zoneinfo import ZoneInfo

from backend.core.config import settings
from backend.modules.payments.schemas import ParsedReceipt

ALMATY_TZ = ZoneInfo(settings.TIMEZONE)
DEFAULT_CURRENCY = "KZT"


def to_almaty(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=ALMATY_TZ)
    return dt.astimezone(ALMATY_TZ)


def normalize_text(value: str | None) -> str:
    if not value:
        return ""
    cleaned = re.sub(r"[^\w\s.]", " ", value.lower(), flags=re.UNICODE)
    return re.sub(r"\s+", " ", cleaned).strip()


def _parse_person_parts(name: str | None) -> tuple[str, list[str]]:
    norm = normalize_text(name)
    if not norm:
        return "", []
    tokens = [t.rstrip(".") for t in norm.split(" ") if t.rstrip(".")]
    if not tokens:
        return "", []
    return tokens[0], tokens[1:]


def is_recipient_match(receipt_recipient: str | None, organizer_name: str | None) -> bool:
    r_norm = normalize_text(receipt_recipient)
    o_norm = normalize_text(organizer_name)
    if not r_norm or not o_norm:
        return False
    if r_norm == o_norm:
        return True

    r_first, r_rest = _parse_person_parts(receipt_recipient)
    o_first, o_rest = _parse_person_parts(organizer_name)
    if not r_first or r_first != o_first:
        return False

    if not r_rest or not o_rest:
        return True

    for rr in r_rest:
        for or_part in o_rest:
            if rr == or_part:
                return True
            if (len(rr) == 1 or len(or_part) == 1) and rr[0] == or_part[0]:
                return True
    return False


def _parse_amount_value(raw_num: str) -> int | float | None:
    cleaned = re.sub(r"\s+", "", raw_num).replace(",", ".")
    if not cleaned:
        return None
    try:
        val = float(cleaned)
    except ValueError:
        return None
    if val <= 0:
        return None
    if val.is_integer():
        return int(val)
    return round(val, 2)


def parse_receipt_text(receipt_id: str, raw_text: str) -> ParsedReceipt:
    text = raw_text or ""

    amount: int | float | None = None
    amount_match = re.search(
        r"(?<!\d)(\d[\d\s]{0,9}(?:[.,]\d{1,2})?)\s*(?:〒|₸|kzt|тенге|[tт7z])(?=\s|$|[^а-яa-z0-9])",
        text,
        flags=re.IGNORECASE,
    )
    if amount_match:
        amount = _parse_amount_value(amount_match.group(1))

    receipt_number: str | None = None
    num_labeled_match = re.search(
        r"(?:(?:№|n[°oº]?)\s*(?:квитанции|чека|операции|документа)|(?:квитанция|номер\s*чека|чек)\s*(?:№|n[°oº]?)?)[:|\s]+([A-Za-z0-9_-]{5,40})",
        text,
        flags=re.IGNORECASE,
    )
    if num_labeled_match and num_labeled_match.group(1):
        candidate = num_labeled_match.group(1).strip()
        if re.fullmatch(r"[A-Za-z0-9_-]{5,40}", candidate):
            receipt_number = candidate

    if not receipt_number:
        kaspi_num_match = re.search(
            r"перевод\s+клиенту\s+kaspi[\s\S]{0,120}?\b(\d{10,25})\b",
            text,
            flags=re.IGNORECASE,
        )
        if kaspi_num_match and kaspi_num_match.group(1):
            receipt_number = kaspi_num_match.group(1).strip()

    if not receipt_number:
        for candidate in re.findall(r"\b(\d{10,25})\b", text):
            if amount is not None and candidate == str(int(amount)):
                continue
            receipt_number = candidate
            break

    paid_at: datetime | None = None
    dt_match = re.search(
        r"(\d{2}\.\d{2}\.\d{4})\s+(\d{2}:\d{2}(?::\d{2})?)",
        text,
    )
    if dt_match:
        date_part, time_part = dt_match.group(1), dt_match.group(2)
        fmt = "%d.%m.%Y %H:%M:%S" if len(time_part.split(":")) == 3 else "%d.%m.%Y %H:%M"
        try:
            naive_dt = datetime.strptime(f"{date_part} {time_part}", fmt)
            paid_at = naive_dt.replace(tzinfo=ALMATY_TZ)
        except ValueError:
            paid_at = None

    recipient: str | None = None
    rec_labeled = re.search(r"(?:получатель)\s*[:|]?\s*(.+)", text, flags=re.IGNORECASE)
    if rec_labeled:
        recipient = rec_labeled.group(1).strip().splitlines()[0].strip(" |\t\r")
    elif amount_match:
        tail = text[amount_match.end():]
        for line in tail.splitlines():
            candidate = line.strip(" |\t\r")
            if not candidate:
                continue
            if re.match(
                r"^(тип перевода|перевод|№|n[°oº]?|дата|комиссия|отправитель|откуда)",
                candidate,
                re.IGNORECASE,
            ):
                break
            recipient = candidate
            break

    sender: str | None = None
    sender_match = re.search(r"(?:отправитель)\s*[:|]?\s*(.+)", text, flags=re.IGNORECASE)
    if sender_match:
        first_line = sender_match.group(1).strip().splitlines()[0].strip(" |\t\r")
        if first_line:
            sender = first_line
        else:
            for line in text[sender_match.end():].splitlines():
                cand = line.strip(" |\t\r")
                if cand:
                    sender = cand
                    break

    return ParsedReceipt(
        receipt_id=receipt_id,
        amount=amount,
        currency=DEFAULT_CURRENCY,
        recipient=recipient,
        sender=sender,
        receipt_number=receipt_number,
        paid_at=paid_at,
        raw_text=text,
    )