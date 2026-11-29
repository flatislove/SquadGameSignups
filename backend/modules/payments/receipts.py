from __future__ import annotations

import base64
from datetime import datetime, timezone
from enum import Enum
import io
import logging
import os
import re
from typing import Any
from urllib.parse import quote
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
import httpx
from pydantic import BaseModel, Field

from backend.core.db import get_db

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

router = APIRouter(prefix="/api/receipts", tags=["receipts"])

ALMATY_TZ = ZoneInfo("Asia/Almaty")
OCR_SPACE_URL = "https://api.ocr.space/Parse/Image"


class ValidationCode(str, Enum):
    MISSING_AMOUNT = "missing_amount"
    MISSING_RECEIPT_NUMBER = "missing_receipt_number"
    MISSING_PAID_AT = "missing_paid_at"
    MISSING_RECIPIENT = "missing_recipient"
    RECIPIENT_MISMATCH = "recipient_mismatch"
    PAID_BEFORE_ANNOUNCEMENT = "paid_before_announcement"
    DUPLICATE_RECEIPT_NUMBER = "duplicate_receipt_number"
    AMOUNT_MISMATCH = "amount_mismatch"
    GAME_PRICE_NOT_SET = "game_price_not_set"


class ValidationIssue(BaseModel):
    code: ValidationCode
    message: str


class ParsedReceipt(BaseModel):
    receipt_id: str
    amount: int | None = None
    currency: str = "KZT"
    recipient: str | None = None
    sender: str | None = None
    receipt_number: str | None = None
    paid_at: datetime | None = None
    raw_text: str


class UnpaidPlayerItem(BaseModel):
    signup_id: str
    user_id: str | None = None
    display_name: str
    is_paid: bool = False


class EligibleGameCard(BaseModel):
    game_id: str
    title: str
    announcement_created_at: datetime
    price: int
    organizer_name: str
    unpaid_players: list[UnpaidPlayerItem]


class ReceiptEvaluationResponse(BaseModel):
    receipt: ParsedReceipt
    is_valid: bool
    errors: list[ValidationIssue] = Field(default_factory=list)
    eligible_games: list[EligibleGameCard] = Field(default_factory=list)


class ReceiptUploadRequest(BaseModel):
    raw_text: str | None = None
    pdf_base64: str | None = None
    image_base64: str | None = None
    webapp_base_url: str = ""


class ReceiptUploadResponse(BaseModel):
    receipt_id: str
    tag: str
    button_text: str
    button_url: str | None = None
    evaluation: ReceiptEvaluationResponse


class MarkPaidRequest(BaseModel):
    receipt_id: str
    game_id: str
    signup_id: str


class MarkPaidResponse(BaseModel):
    ok: bool
    receipt_id: str
    receipt_number: str
    game_id: str
    signup_id: str
    player_name: str
    paid_amount: int


# Кэш распознанных чеков в памяти процесса + использованные номера чеков по играм
RECEIPTS_STORE: dict[str, ParsedReceipt] = {}
USED_RECEIPT_NUMBERS_BY_GAME: dict[str, set[str]] = {}


def _parse_cost_to_int(raw_cost: Any) -> int | None:
    if raw_cost is None:
        return None
    if isinstance(raw_cost, bool):
        return None
    if isinstance(raw_cost, (int, float)):
        return int(raw_cost)
    digits = re.sub(r"[^\d]", "", str(raw_cost))
    if not digits:
        return None
    return int(digits)


def _parse_dt(raw_dt: Any) -> datetime:
    if isinstance(raw_dt, datetime):
        return _to_almaty(raw_dt)
    if isinstance(raw_dt, str) and raw_dt.strip():
        s = raw_dt.strip().replace("Z", "+00:00")
        try:
            return _to_almaty(datetime.fromisoformat(s))
        except ValueError:
            pass
    return datetime.now(ALMATY_TZ)


def _build_game_title(row: dict[str, Any]) -> str:
    loc = str(row.get("loc_name") or "").strip()
    date_str = str(row.get("date") or "").strip()
    time_start = str(row.get("time_start") or "").strip()[:5]
    parts = [p for p in (loc, date_str, time_start) if p]
    return " · ".join(parts) if parts else f"Игра {row.get('id')}"


def load_active_games_with_signups() -> tuple[list[dict[str, Any]], dict[str, set[str]]]:
    """
    Загружает активные игры и записи участников из Supabase.
    """
    db = get_db()
    used_by_game: dict[str, set[str]] = {
        gid: set(nums) for gid, nums in USED_RECEIPT_NUMBERS_BY_GAME.items()
    }

    games_res = (
        db.table("games")
        .select("*")
        .eq("status", "active")
        .order("created_at", desc=True)
        .execute()
    )
    game_rows = games_res.data or []
    if not game_rows:
        return [], used_by_game

    game_ids = [str(g["id"]) for g in game_rows if g.get("id") is not None]

    signups_by_game: dict[str, list[dict[str, Any]]] = {gid: [] for gid in game_ids}
    try:
        signups_res = (
            db.table("signups")
            .select("*")
            .in_("game_id", game_ids)
            .execute()
        )
        for s in signups_res.data or []:
            gid = str(s.get("game_id"))
            if gid not in signups_by_game:
                continue
            receipt_num = s.get("paid_receipt_number") or s.get("receipt_number")
            if receipt_num:
                used_by_game.setdefault(gid, set()).add(str(receipt_num).strip())

            display_name = (
                s.get("player_name")
                or s.get("display_name")
                or s.get("name")
                or s.get("username")
                or f"Участник {s.get('id')}"
            )
            signups_by_game[gid].append(
                {
                    "signup_id": str(s.get("id")),
                    "user_id": str(s["user_id"]) if s.get("user_id") is not None else None,
                    "name": str(display_name),
                    "is_paid": bool(s.get("is_paid", False)),
                }
            )
    except Exception as exc:
        logger.warning("Failed to load signups for active games: %s", exc)

    normalized_games: list[dict[str, Any]] = []
    for row in game_rows:
        gid = str(row["id"])
        status = str(row.get("status") or "").lower()
        normalized_games.append(
            {
                "id": gid,
                "title": _build_game_title(row),
                "organizer_name": str(row.get("org_name") or "").strip(),
                "created_at": _parse_dt(row.get("created_at")),
                "price": _parse_cost_to_int(row.get("cost")),
                "is_finished": status in {"finished", "completed", "closed", "cancelled"},
                "signups": signups_by_game.get(gid, []),
            }
        )

    return normalized_games, used_by_game


def ocr_pdf_via_ocr_space(pdf_bytes: bytes, language: str = "rus") -> str:
    """
    Распознаёт PDF-квитанцию (в т.ч. картинку внутри PDF) через бесплатный OCR.space API.
    Требует переменную окружения OCR_SPACE_API_KEY.
    """
    api_key = os.getenv("OCR_SPACE_API_KEY", "").strip()
    if not pdf_bytes or not api_key:
        if not api_key:
            logger.warning("OCR_SPACE_API_KEY is not set; skipping OCR.space PDF fallback")
        return ""

    try:
        with httpx.Client(timeout=30.0) as client:
            resp = client.post(
                OCR_SPACE_URL,
                data={
                    "apikey": api_key,
                    "language": language,
                    "isOverlayRequired": "false",
                    "filetype": "PDF",
                },
                files={"file": ("receipt.pdf", pdf_bytes, "application/pdf")},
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
        logger.warning("OCR.space PDF request failed: %s", exc)
        return ""


def ocr_image_via_ocr_space(image_bytes: bytes, language: str = "rus") -> str:
    """
    Распознаёт изображение чека через OCR.space API.
    """
    api_key = os.getenv("OCR_SPACE_API_KEY", "").strip()
    if not image_bytes or not api_key:
        return ""

    try:
        with httpx.Client(timeout=30.0) as client:
            resp = client.post(
                OCR_SPACE_URL,
                data={
                    "apikey": api_key,
                    "language": language,
                    "isOverlayRequired": "false",
                },
                files={"file": ("receipt.png", image_bytes, "image/png")},
            )
            resp.raise_for_status()
            payload = resp.json()

        if payload.get("IsErroredOnProcessing"):
            logger.warning("OCR.space image processing error: %s", payload.get("ErrorMessage"))
            return ""

        parsed_results = payload.get("ParsedResults") or []
        return "\n".join(
            (item.get("ParsedText") or "").strip()
            for item in parsed_results
            if (item.get("ParsedText") or "").strip()
        ).strip()
    except Exception as exc:
        logger.warning("OCR.space image request failed: %s", exc)
        return ""


def extract_text_from_pdf_bytes(pdf_bytes: bytes) -> str:
    """
    Извлекает текст из PDF-квитанции: сначала через pypdf, затем через OCR.space.
    """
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
    """
    Распознаёт текст со скриншота или фото чека:
    сначала через локальный Tesseract (если установлен), затем через OCR.space.
    """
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


def _decode_base64_field(value: str | None, field_name: str) -> bytes | None:
    if not value:
        return None
    clean = value.strip()
    if "," in clean and clean.startswith("data:"):
        clean = clean.split(",", 1)[1]
    try:
        return base64.b64decode(clean, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Некорректный base64 для поля {field_name}") from exc


def _normalize_text(value: str | None) -> str:
    if not value:
        return ""
    cleaned = re.sub(r"[^\w\s.]", " ", value.lower(), flags=re.UNICODE)
    return re.sub(r"\s+", " ", cleaned).strip()


def _parse_person_parts(name: str | None) -> tuple[str, list[str]]:
    norm = _normalize_text(name)
    if not norm:
        return "", []
    tokens = [t.rstrip(".") for t in norm.split(" ") if t.rstrip(".")]
    if not tokens:
        return "", []
    return tokens[0], tokens[1:]


def is_recipient_match(receipt_recipient: str | None, organizer_name: str | None) -> bool:
    """
    Сравнивает получателя из чека и организатора игры.
    """
    r_norm = _normalize_text(receipt_recipient)
    o_norm = _normalize_text(organizer_name)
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
            if rr == or_part or (rr and or_part and rr[0] == or_part[0]):
                return True
    return False


def _to_almaty(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=ALMATY_TZ)
    return dt.astimezone(ALMATY_TZ)


def parse_receipt_text(receipt_id: str, raw_text: str) -> ParsedReceipt:
    """
    Извлекает сумму, получателя, номер квитанции и дату/время из текста чека.
    """
    text = raw_text or ""

    # 1. Сумма: например "2 400 T", "2400〒", "2 400 ₸", "2400 KZT"
    amount: int | None = None
    amount_match = re.search(
        r"(?<!\d)(\d[\d\s]{0,9})(?:\s*(?:〒|₸|kzt|тенге|[tт7z]))(?=\s|$|[^а-яa-z0-9])",
        text,
        flags=re.IGNORECASE,
    )
    if amount_match:
        digits_only = re.sub(r"\s+", "", amount_match.group(1))
        if digits_only.isdigit():
            amount = int(digits_only)

    # 2. Номер квитанции: сначала рядом с меткой, затем после "Перевод клиенту Kaspi" или длинное число
    receipt_number: str | None = None
    num_labeled_match = re.search(
        r"(?:(?:№|n[°oº]?)\s*(?:квитанции|чека)|(?:квитанция|номер\s*чека|чек)\s*(?:№|n[°oº]?)?)[:|\s]+([A-Za-z0-9_-]{4,40})",
        text,
        flags=re.IGNORECASE,
    )
    if num_labeled_match and num_labeled_match.group(1):
        candidate = num_labeled_match.group(1).strip()
        if re.fullmatch(r"\d{8,30}", candidate):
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
            if amount is not None and candidate == str(amount):
                continue
            receipt_number = candidate
            break

    # 3. Дата и время (например "26.11.2026 15:40" или "26.11.2026 15:40:12")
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

    # 4. Получатель
    recipient: str | None = None
    rec_labeled = re.search(
        r"(?:получатель)\s*[:|]?\s*(.+)",
        text,
        flags=re.IGNORECASE,
    )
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

    # 5. Отправитель
    sender: str | None = None
    sender_match = re.search(
        r"(?:отправитель)\s*[:|]?\s*(.+)",
        text,
        flags=re.IGNORECASE,
    )
    if sender_match:
        first_line = sender_match.group(1).strip().splitlines()[0].strip(" |\t\r")
        if first_line:
            sender = first_line
        else:
            after_sender = text[sender_match.end():]
            for line in after_sender.splitlines():
                cand = line.strip(" |\t\r")
                if cand:
                    sender = cand
                    break

    return ParsedReceipt(
        receipt_id=receipt_id,
        amount=amount,
        currency="KZT",
        recipient=recipient,
        sender=sender,
        receipt_number=receipt_number,
        paid_at=paid_at,
        raw_text=text,
    )


def evaluate_receipt_against_games(
    receipt: ParsedReceipt,
    games: list[dict[str, Any]],
    used_numbers_by_game: dict[str, set[str]],
) -> ReceiptEvaluationResponse:
    """
    Вся логика валидации чека и отбора подходящих игр выполняется на сервере.
    Игры возвращаются только если чек валиден и подходит под условия игры.
    """
    base_errors: list[ValidationIssue] = []

    if receipt.amount is None:
        base_errors.append(
            ValidationIssue(
                code=ValidationCode.MISSING_AMOUNT,
                message="Не удалось распознать сумму в чеке",
            )
        )
    if not receipt.receipt_number:
        base_errors.append(
            ValidationIssue(
                code=ValidationCode.MISSING_RECEIPT_NUMBER,
                message="Не удалось распознать номер чека",
            )
        )
    if receipt.paid_at is None:
        base_errors.append(
            ValidationIssue(
                code=ValidationCode.MISSING_PAID_AT,
                message="Не удалось распознать дату и время оплаты в чеке",
            )
        )
    if not receipt.recipient:
        base_errors.append(
            ValidationIssue(
                code=ValidationCode.MISSING_RECIPIENT,
                message="Не удалось распознать получателя в чеке",
            )
        )

    if base_errors:
        return ReceiptEvaluationResponse(
            receipt=receipt,
            is_valid=False,
            errors=base_errors,
            eligible_games=[],
        )

    assert receipt.amount is not None
    assert receipt.receipt_number is not None
    assert receipt.paid_at is not None
    assert receipt.recipient is not None

    paid_dt_local = _to_almaty(receipt.paid_at)
    active_games = [g for g in games if not g.get("is_finished", False)]

    matched_by_organizer = [
        g for g in active_games if is_recipient_match(receipt.recipient, g.get("organizer_name"))
    ]

    if not matched_by_organizer:
        return ReceiptEvaluationResponse(
            receipt=receipt,
            is_valid=False,
            errors=[
                ValidationIssue(
                    code=ValidationCode.RECIPIENT_MISMATCH,
                    message=f"Получатель «{receipt.recipient}» не совпадает с организатором активных игр",
                )
            ],
            eligible_games=[],
        )

    game_specific_errors: list[ValidationIssue] = []
    eligible_cards: list[EligibleGameCard] = []

    for game in matched_by_organizer:
        game_id = str(game["id"])
        title = str(game.get("title") or f"Игра {game_id}")
        organizer_name = str(game.get("organizer_name") or "")
        created_at = _to_almaty(game["created_at"])
        price = game.get("price")

        game_failed = False

        if price is None:
            game_failed = True
            game_specific_errors.append(
                ValidationIssue(
                    code=ValidationCode.GAME_PRICE_NOT_SET,
                    message=f"«{title}»: не задана стоимость игры",
                )
            )
        elif int(price) != receipt.amount:
            game_failed = True
            game_specific_errors.append(
                ValidationIssue(
                    code=ValidationCode.AMOUNT_MISMATCH,
                    message=f"«{title}»: сумма чека ({receipt.amount} ₸) не совпадает со стоимостью игры ({int(price)} ₸)",
                )
            )

        if paid_dt_local <= created_at:
            game_failed = True
            game_specific_errors.append(
                ValidationIssue(
                    code=ValidationCode.PAID_BEFORE_ANNOUNCEMENT,
                    message=f"«{title}»: дата оплаты в чеке раньше создания анонса",
                )
            )

        used_nums = used_numbers_by_game.get(game_id, set())
        if receipt.receipt_number in used_nums:
            game_failed = True
            game_specific_errors.append(
                ValidationIssue(
                    code=ValidationCode.DUPLICATE_RECEIPT_NUMBER,
                    message=f"«{title}»: чек № {receipt.receipt_number} уже использован для этой игры",
                )
            )

        if not game_failed and price is not None:
            unpaid = [
                UnpaidPlayerItem(
                    signup_id=str(s["signup_id"]),
                    user_id=str(s["user_id"]) if s.get("user_id") is not None else None,
                    display_name=str(s.get("name") or f"Участник {s['signup_id']}"),
                    is_paid=False,
                )
                for s in game.get("signups", [])
                if not s.get("is_paid", False)
            ]
            eligible_cards.append(
                EligibleGameCard(
                    game_id=game_id,
                    title=title,
                    announcement_created_at=created_at,
                    price=int(price),
                    organizer_name=organizer_name,
                    unpaid_players=unpaid,
                )
            )

    unique_errors: list[ValidationIssue] = []
    seen_msgs: set[str] = set()
    for err in game_specific_errors:
        if err.message not in seen_msgs:
            seen_msgs.add(err.message)
            unique_errors.append(err)

    is_valid = len(unique_errors) == 0 and len(eligible_cards) > 0
    return ReceiptEvaluationResponse(
        receipt=receipt,
        is_valid=is_valid,
        errors=unique_errors,
        eligible_games=eligible_cards if is_valid else [],
    )


def build_receipt_page_url(receipt_id: str, base_webapp_url: str) -> str | None:
    if not base_webapp_url:
        return None
    sep = "&" if "?" in base_webapp_url else "?"
    return f"{base_webapp_url}{sep}receipt_id={quote(receipt_id)}"


def process_receipt_payload(
    raw_text: str | None = None,
    pdf_bytes: bytes | None = None,
    image_bytes: bytes | None = None,
    webapp_base_url: str = "",
) -> ReceiptUploadResponse:
    """
    Распознаёт чек (текст, PDF или изображение), сохраняет его на сервере
    и возвращает оценку + данные кнопки.
    """
    text = (raw_text or "").strip()
    if not text and pdf_bytes:
        text = extract_text_from_pdf_bytes(pdf_bytes)
    if not text and image_bytes:
        text = extract_text_from_image_bytes(image_bytes)

    receipt_id = uuid4().hex
    logger.info("Receipt %s extracted text length=%d:\n%s", receipt_id, len(text), text)

    parsed = parse_receipt_text(receipt_id=receipt_id, raw_text=text)
    RECEIPTS_STORE[receipt_id] = parsed

    games, used_by_game = load_active_games_with_signups()
    evaluation = evaluate_receipt_against_games(
        receipt=parsed,
        games=games,
        used_numbers_by_game=used_by_game,
    )

    tag = "#чек_валиден" if evaluation.is_valid else "#чек_ошибка"
    button_text = "Открыть чек" if evaluation.is_valid else "Посмотреть причины"
    button_url = build_receipt_page_url(receipt_id=receipt_id, base_webapp_url=webapp_base_url)

    return ReceiptUploadResponse(
        receipt_id=receipt_id,
        tag=tag,
        button_text=button_text,
        button_url=button_url,
        evaluation=evaluation,
    )


@router.post("/upload", response_model=ReceiptUploadResponse)
def upload_receipt(payload: ReceiptUploadRequest) -> ReceiptUploadResponse:
    pdf_bytes = _decode_base64_field(payload.pdf_base64, "pdf_base64")
    image_bytes = _decode_base64_field(payload.image_base64, "image_base64")

    return process_receipt_payload(
        raw_text=payload.raw_text,
        pdf_bytes=pdf_bytes,
        image_bytes=image_bytes,
        webapp_base_url=payload.webapp_base_url,
    )


@router.get("/{receipt_id}", response_model=ReceiptEvaluationResponse)
def get_receipt_evaluation(receipt_id: str) -> ReceiptEvaluationResponse:
    receipt = RECEIPTS_STORE.get(receipt_id)
    if not receipt:
        raise HTTPException(status_code=404, detail="Чек не найден")

    games, used_by_game = load_active_games_with_signups()
    return evaluate_receipt_against_games(
        receipt=receipt,
        games=games,
        used_numbers_by_game=used_by_game,
    )


@router.post("/mark-paid", response_model=MarkPaidResponse)
def mark_player_paid(payload: MarkPaidRequest) -> MarkPaidResponse:
    receipt = RECEIPTS_STORE.get(payload.receipt_id)
    if not receipt:
        raise HTTPException(status_code=404, detail="Чек не найден")

    games, used_by_game = load_active_games_with_signups()
    game = next((g for g in games if str(g["id"]) == str(payload.game_id)), None)
    if not game:
        raise HTTPException(status_code=404, detail="Игра не найдена")

    evaluation = evaluate_receipt_against_games(
        receipt=receipt,
        games=[game],
        used_numbers_by_game=used_by_game,
    )
    if not evaluation.is_valid or not evaluation.eligible_games:
        reasons = "; ".join(e.message for e in evaluation.errors) or "Чек не прошёл валидацию"
        raise HTTPException(status_code=400, detail=reasons)

    target_signup = next(
        (s for s in game.get("signups", []) if str(s.get("signup_id")) == str(payload.signup_id)),
        None,
    )
    if not target_signup:
        raise HTTPException(status_code=404, detail="Участник не найден в записи на игру")
    if target_signup.get("is_paid"):
        raise HTTPException(status_code=400, detail="Оплата этому участнику уже проставлена")

    assert receipt.receipt_number is not None
    assert receipt.amount is not None

    db = get_db()
    try:
        db.table("signups").update(
            {
                "is_paid": True,
                "paid_receipt_number": receipt.receipt_number,
            }
        ).eq("id", payload.signup_id).execute()
    except Exception:
        db.table("signups").update({"is_paid": True}).eq("id", payload.signup_id).execute()

    USED_RECEIPT_NUMBERS_BY_GAME.setdefault(str(payload.game_id), set()).add(receipt.receipt_number)

    return MarkPaidResponse(
        ok=True,
        receipt_id=receipt.receipt_id,
        receipt_number=receipt.receipt_number,
        game_id=str(payload.game_id),
        signup_id=str(payload.signup_id),
        player_name=str(target_signup.get("name") or f"Участник {payload.signup_id}"),
        paid_amount=receipt.amount,
    )