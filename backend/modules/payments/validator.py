from __future__ import annotations

from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from backend.modules.payments.parser import ALMATY_TZ, is_recipient_match, to_almaty
from backend.modules.payments.schemas import (
    EligibleGameCard,
    ParsedReceipt,
    ReceiptEvaluationResponse,
    UnpaidPlayerItem,
    ValidationCode,
    ValidationIssue,
)

INVALID_RECEIPT_MESSAGE = "Чек отклонён"
VALID_RECEIPT_MESSAGE = "Чек принят"


def _to_decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        dec = Decimal(str(value).replace(",", ".").strip())
    except (InvalidOperation, ValueError):
        return None
    if not dec.is_finite():
        return None
    return dec


def _normalize_price_value(price_dec: Decimal) -> int | float:
    if not price_dec.is_finite():
        return 0
    if price_dec == price_dec.to_integral_value():
        return int(price_dec)
    return float(price_dec.normalize())


def _is_game_closed_or_finished(game: dict[str, Any]) -> bool:
    status = str(game.get("status") or "").strip().lower()
    if status in {"closed", "finished", "cancelled"}:
        return True
    return bool(game.get("is_finished", False))


def _invalid_response(reasons: list[str] | None = None) -> ReceiptEvaluationResponse:
    issues = [
        ValidationIssue(
            code=ValidationCode.VALIDATION_FAILED,
            message=reason,
        )
        for reason in (reasons or [])
        if reason
    ]
    if not issues:
        issues = [
            ValidationIssue(
                code=ValidationCode.VALIDATION_FAILED,
                message=INVALID_RECEIPT_MESSAGE,
            )
        ]
    return ReceiptEvaluationResponse(
        is_valid=False,
        summary_message=INVALID_RECEIPT_MESSAGE,
        errors=issues,
        eligible_games=[],
    )


def _normalize_receipt_number(raw: Any) -> str:
    return str(raw or "").strip().upper()


def _collect_all_used_receipt_numbers(used_numbers_by_game: dict[str, set[str]]) -> set[str]:
    used_all: set[str] = set()
    for nums in (used_numbers_by_game or {}).values():
        for num in nums or ():
            clean = _normalize_receipt_number(num)
            if clean:
                used_all.add(clean)
    return used_all


def evaluate_receipt_against_games(
    receipt: ParsedReceipt,
    games: list[dict[str, Any]],
    used_numbers_by_game: dict[str, set[str]],
) -> ReceiptEvaluationResponse:
    clean_receipt_number = str(receipt.receipt_number or "").strip()
    norm_receipt_number = _normalize_receipt_number(clean_receipt_number)
    clean_recipient = str(receipt.recipient or "").strip()
    amount_dec = _to_decimal(receipt.amount)
    now_almaty = datetime.now(ALMATY_TZ)

    reasons: list[str] = []
    if not clean_receipt_number:
        reasons.append("Не распознан номер чека (receipt_number)")
    if not clean_recipient:
        reasons.append("Не распознан получатель (recipient)")
    if amount_dec is None or amount_dec <= Decimal("0"):
        reasons.append("Не распознана или некорректна сумма чека (amount)")

    used_in_group = _collect_all_used_receipt_numbers(used_numbers_by_game)
    if norm_receipt_number and norm_receipt_number in used_in_group:
        reasons.append(f"Номер чека «{clean_receipt_number}» уже использован")

    active_games = [g for g in games if not _is_game_closed_or_finished(g)]
    matched_by_organizer = (
        [
            g
            for g in active_games
            if is_recipient_match(clean_recipient, g.get("organizer_name"))
            or (g.get("recipient") and is_recipient_match(clean_recipient, g.get("recipient")))
        ]
        if clean_recipient
        else []
    )

    if clean_recipient and not matched_by_organizer:
        candidates = [
            f"{g.get('organizer_name') or ''} / {g.get('recipient') or ''}".strip(" /")
            for g in active_games
        ]
        reasons.append(
            f"Получатель «{clean_recipient}» не совпал с активными играми (кандидаты: {', '.join(candidates) or 'нет активных игр'})"
        )

    if reasons:
        return _invalid_response(reasons)

    eligible_cards: list[EligibleGameCard] = []

    for game in matched_by_organizer:
        game_id = str(game["id"])
        title = str(game.get("title") or f"Игра {game_id}")
        created_at = to_almaty(game["created_at"]) if game.get("created_at") else now_almaty
        raw_fee = game.get("entry_fee") if game.get("entry_fee") is not None else game.get("price")
        price_dec = _to_decimal(raw_fee) or Decimal("0")
        if price_dec < Decimal("0"):
            price_dec = Decimal("0")
        organizer_name = str(game.get("organizer_name") or "").strip()

        unpaid = [
            UnpaidPlayerItem(
                signup_id=str(s["signup_id"]),
                user_id=str(s["user_id"]) if s.get("user_id") is not None else None,
                display_name=str(s.get("name") or f"Участник {s['signup_id']}"),
                is_paid=False,
            )
            for s in game.get("signups", [])
            if not s.get("is_paid", False)
            and str(s.get("signup_status") or "").strip().lower() not in {"cancelled", "reserve"}
        ]
        eligible_cards.append(
            EligibleGameCard(
                game_id=game_id,
                title=title,
                announcement_created_at=created_at,
                price=_normalize_price_value(price_dec),
                organizer_name=organizer_name,
                unpaid_players=unpaid,
            )
        )

    if not eligible_cards:
        return _invalid_response(["Нет подходящих активных игр для зачисления"])

    return ReceiptEvaluationResponse(
        is_valid=True,
        summary_message=VALID_RECEIPT_MESSAGE,
        errors=[],
        eligible_games=eligible_cards,
    )