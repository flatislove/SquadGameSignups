from __future__ import annotations

import base64
from datetime import datetime, timezone
import logging
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from backend.core.db import get_db
from backend.modules.payments.receipts import (
    EligibleGameCard,
    ParsedReceipt,
    ReceiptEvaluationResponse,
    _to_almaty,
    evaluate_receipt_against_games,
    extract_text_from_pdf_bytes,
    parse_receipt_text,
)

router = APIRouter(prefix="/api/receipts", tags=["receipts"])
logger = logging.getLogger(__name__)


class BotReceiptIngestRequest(BaseModel):
    receipt_id: str
    raw_text: str | None = None
    pdf_base64: str | None = None
    user_id: str | None = None


class BotReceiptIngestResponse(BaseModel):
    receipt_id: str
    tag: str
    button_text: str
    evaluation: ReceiptEvaluationResponse


class MarkPaidByReceiptRequest(BaseModel):
    receipt_id: str
    game_id: str
    signup_id: str


class MarkPaidByReceiptResponse(BaseModel):
    ok: bool
    receipt_id: str
    receipt_number: str
    game_id: str
    signup_id: str
    player_name: str
    paid_amount: int


def _load_games_and_used_receipts(db: Any) -> tuple[list[dict[str, Any]], dict[str, set[str]]]:
    games_resp = db.table("games").select("*").execute()
    games_rows = getattr(games_resp, "data", None) or []

    signups_resp = db.table("signups").select("*").execute()
    signups_rows = getattr(signups_resp, "data", None) or []

    payments_resp = db.table("payments").select("*").execute()
    payments_rows = getattr(payments_resp, "data", None) or []

    paid_signup_ids: set[str] = set()
    used_numbers_by_game: dict[str, set[str]] = {}

    for p in payments_rows:
        gid = str(p.get("game_id") or "")
        status = str(p.get("status") or "").lower()
        r_num = p.get("receipt_number")
        if gid and r_num and status in {"paid", "confirmed", "approved", "verified", "pending"}:
            used_numbers_by_game.setdefault(gid, set()).add(str(r_num).strip())
        if status in {"paid", "confirmed", "approved", "verified"}:
            if p.get("signup_id") is not None:
                paid_signup_ids.add(str(p["signup_id"]))

    signups_by_game: dict[str, list[dict[str, Any]]] = {}
    for s in signups_rows:
        gid = str(s.get("game_id") or "")
        if not gid:
            continue
        sid = str(s.get("id") or s.get("signup_id") or "")
        is_paid = bool(s.get("is_paid")) or (sid in paid_signup_ids)
        display_name = (
            s.get("player_name")
            or s.get("user_name")
            or s.get("full_name")
            or s.get("name")
            or s.get("username")
            or f"Участник {sid}"
        )
        signups_by_game.setdefault(gid, []).append(
            {
                "signup_id": sid,
                "user_id": str(s["user_id"]) if s.get("user_id") is not None else None,
                "name": str(display_name),
                "is_paid": is_paid,
            }
        )

    formatted_games: list[dict[str, Any]] = []
    for g in games_rows:
        gid = str(g.get("id") or g.get("game_id") or "")
        if not gid:
            continue
        status = str(g.get("status") or "").lower()
        is_finished = bool(g.get("is_finished")) or status in {"finished", "completed", "cancelled", "archived"}
        created_raw = g.get("created_at") or g.get("announcement_created_at")
        if isinstance(created_raw, datetime):
            created_at = created_raw
        elif created_raw:
            created_at = datetime.fromisoformat(str(created_raw).replace("Z", "+00:00"))
        else:
            created_at = datetime.now(timezone.utc)

        organizer_name = (
            g.get("organizer_name")
            or g.get("organizer")
            or g.get("host_name")
            or g.get("created_by_name")
            or ""
        )
        price = g.get("price") if g.get("price") is not None else g.get("amount")

        formatted_games.append(
            {
                "id": gid,
                "title": g.get("title") or g.get("name") or g.get("loc_name") or f"Игра {gid}",
                "is_finished": is_finished,
                "organizer_name": organizer_name,
                "created_at": created_at,
                "price": int(price) if price is not None and str(price).strip() != "" else None,
                "signups": signups_by_game.get(gid, []),
            }
        )

    return formatted_games, used_numbers_by_game


def _save_parsed_receipt(db: Any, parsed: ParsedReceipt, user_id: str | None = None) -> None:
    record: dict[str, Any] = {
        "id": parsed.receipt_id,
        "amount": parsed.amount,
        "currency": parsed.currency,
        "recipient": parsed.recipient,
        "sender": parsed.sender,
        "receipt_number": parsed.receipt_number,
        "paid_at": parsed.paid_at.isoformat() if parsed.paid_at else None,
        "raw_text": parsed.raw_text,
    }
    if user_id is not None:
        record["user_id"] = user_id

    try:
        db.table("receipts").upsert(record, on_conflict="id").execute()
    except Exception as exc:
        logger.warning(f"Failed to upsert receipt {parsed.receipt_id} into receipts table: {exc}")


def _load_receipt_by_id(db: Any, receipt_id: str) -> ParsedReceipt | None:
    try:
        resp = db.table("receipts").select("*").eq("id", receipt_id).limit(1).execute()
        rows = getattr(resp, "data", None) or []
        if not rows:
            return None
        row = rows[0]
        paid_raw = row.get("paid_at")
        paid_at = None
        if isinstance(paid_raw, datetime):
            paid_at = _to_almaty(paid_raw)
        elif paid_raw:
            paid_at = _to_almaty(datetime.fromisoformat(str(paid_raw).replace("Z", "+00:00")))

        return ParsedReceipt(
            receipt_id=str(row["id"]),
            amount=int(row["amount"]) if row.get("amount") is not None else None,
            currency=str(row.get("currency") or "KZT"),
            recipient=row.get("recipient"),
            sender=row.get("sender"),
            receipt_number=row.get("receipt_number"),
            paid_at=paid_at,
            raw_text=str(row.get("raw_text") or ""),
        )
    except Exception as exc:
        logger.warning(f"Failed to load receipt {receipt_id}: {exc}")
        return None


@router.post("/ingest", response_model=BotReceiptIngestResponse)
def ingest_receipt_from_bot(payload: BotReceiptIngestRequest) -> BotReceiptIngestResponse:
    db = get_db()
    text = (payload.raw_text or "").strip()
    if not text and payload.pdf_base64:
        try:
            pdf_bytes = base64.b64decode(payload.pdf_base64)
            text = extract_text_from_pdf_bytes(pdf_bytes)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Некорректный base64 PDF-файла") from exc

    parsed = parse_receipt_text(receipt_id=payload.receipt_id, raw_text=text)
    _save_parsed_receipt(db=db, parsed=parsed, user_id=payload.user_id)

    games, used_numbers = _load_games_and_used_receipts(db)
    evaluation = evaluate_receipt_against_games(
        receipt=parsed,
        games=games,
        used_numbers_by_game=used_numbers,
    )

    return BotReceiptIngestResponse(
        receipt_id=parsed.receipt_id,
        tag="#чек_валиден" if evaluation.is_valid else "#чек_ошибка",
        button_text="Открыть чек" if evaluation.is_valid else "Посмотреть причины",
        evaluation=evaluation,
    )


@router.get("/{receipt_id}", response_model=ReceiptEvaluationResponse)
def get_receipt_evaluation(receipt_id: str) -> ReceiptEvaluationResponse:
    db = get_db()
    receipt = _load_receipt_by_id(db, receipt_id)
    if not receipt:
        raise HTTPException(status_code=404, detail="Чек не найден")

    games, used_numbers = _load_games_and_used_receipts(db)
    evaluation = evaluate_receipt_against_games(
        receipt=receipt,
        games=games,
        used_numbers_by_game=used_numbers,
    )

    filtered_games: list[EligibleGameCard] = []
    for card in evaluation.eligible_games:
        filtered_games.append(
            EligibleGameCard(
                game_id=card.game_id,
                title=card.title,
                announcement_created_at=card.announcement_created_at,
                price=card.price,
                organizer_name=card.organizer_name,
                unpaid_players=[p for p in card.unpaid_players if not p.is_paid],
            )
        )

    return ReceiptEvaluationResponse(
        receipt=evaluation.receipt,
        is_valid=evaluation.is_valid,
        errors=evaluation.errors,
        eligible_games=filtered_games,
    )


@router.post("/mark-paid", response_model=MarkPaidByReceiptResponse)
def mark_player_paid_by_receipt(payload: MarkPaidByReceiptRequest) -> MarkPaidByReceiptResponse:
    db = get_db()
    receipt = _load_receipt_by_id(db, payload.receipt_id)
    if not receipt:
        raise HTTPException(status_code=404, detail="Чек не найден")

    games, used_numbers = _load_games_and_used_receipts(db)
    target_game = next((g for g in games if str(g["id"]) == str(payload.game_id)), None)
    if not target_game:
        raise HTTPException(status_code=404, detail="Игра не найдена")

    evaluation = evaluate_receipt_against_games(
        receipt=receipt,
        games=[target_game],
        used_numbers_by_game=used_numbers,
    )
    if not evaluation.is_valid or not evaluation.eligible_games:
        reasons = "; ".join(e.message for e in evaluation.errors) or "Чек не прошёл валидацию"
        raise HTTPException(status_code=400, detail=reasons)

    unpaid_map = {p.signup_id: p for p in evaluation.eligible_games[0].unpaid_players}
    player = unpaid_map.get(str(payload.signup_id))
    if not player:
        raise HTTPException(status_code=400, detail="Участник не найден среди неоплаченных игроков этой игры")

    assert receipt.receipt_number is not None
    assert receipt.amount is not None

    now_iso = datetime.now(timezone.utc).isoformat()
    payment_row: dict[str, Any] = {
        "game_id": payload.game_id,
        "signup_id": payload.signup_id,
        "receipt_id": receipt.receipt_id,
        "receipt_number": receipt.receipt_number,
        "amount": receipt.amount,
        "status": "paid",
        "paid_at": now_iso,
    }
    if player.user_id:
        payment_row["user_id"] = player.user_id

    try:
        db.table("payments").upsert(payment_row, on_conflict="game_id,user_id").execute()
    except Exception:
        db.table("payments").insert(payment_row).execute()

    try:
        db.table("signups").update({"is_paid": True}).eq("id", payload.signup_id).execute()
    except Exception as exc:
        logger.warning(f"Failed to update signup {payload.signup_id} is_paid flag: {exc}")

    return MarkPaidByReceiptResponse(
        ok=True,
        receipt_id=receipt.receipt_id,
        receipt_number=receipt.receipt_number,
        game_id=payload.game_id,
        signup_id=payload.signup_id,
        player_name=player.display_name,
        paid_amount=receipt.amount,
    )