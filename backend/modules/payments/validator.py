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
        return Decimal(str(value).replace(",", ".").strip())
    except (InvalidOperation, ValueError):
        return None


def _normalize_price_value(price_dec: Decimal) -> int | float:
    if price_dec == price_dec.to_integral_value():
        return int(price_dec)
    return float(price_dec.normalize())


def _is_game_closed_or_finished(game: dict[str, Any]) -> bool:
    status = str(game.get("status") or "").strip().lower()
    if status in {"closed", "finished", "cancelled"}:
        return True
    return bool(game.get("is_finished", False))


def _invalid_response() -> ReceiptEvaluationResponse:
    return ReceiptEvaluationResponse(
        is_valid=False,
        summary_message=INVALID_RECEIPT_MESSAGE,
        errors=[
            ValidationIssue(
                code=ValidationCode.VALIDATION_FAILED,
                message=INVALID_RECEIPT_MESSAGE,
            )
        ],
        eligible_games=[],
    )


def _collect_all_used_receipt_numbers(used_numbers_by_game: dict[str, set[str]]) -> set[str]:
    used_all: set[str] = set()
    for nums in (used_numbers_by_game or {}).values():
        for num in nums or ():
            clean = str(num or "").strip()
            if clean:
                used_all.add(clean)
    return used_all


def evaluate_receipt_against_games(
    receipt: ParsedReceipt,
    games: list[dict[str, Any]],
    used_numbers_by_game: dict[str, set[str]],
) -> ReceiptEvaluationResponse:
    """
    Evaluates a receipt against active games in the group:
    - Checks recipient match against organizer/group recipient
    - Checks receipt number uniqueness across the group (without checking sum)
    - Checks receipt date is today in Almaty timezone
    - Returns only general status without leaking receipt details or validation rules.
    """
    clean_receipt_number = str(receipt.receipt_number or "").strip()
    clean_recipient = str(receipt.recipient or "").strip()

    if not clean_receipt_number or not clean_recipient or receipt.paid_at is None:
        return _invalid_response()

    receipt_dt = to_almaty(receipt.paid_at)
    now_almaty = datetime.now(ALMATY_TZ)
    if receipt_dt.date() != now_almaty.date():
        return _invalid_response()

    used_in_group = _collect_all_used_receipt_numbers(used_numbers_by_game)
    if clean_receipt_number in used_in_group:
        return _invalid_response()

    active_games = [g for g in games if not _is_game_closed_or_finished(g)]
    matched_by_organizer = [
        g
        for g in active_games
        if is_recipient_match(clean_recipient, g.get("organizer_name"))
        or (g.get("recipient") and is_recipient_match(clean_recipient, g.get("recipient")))
    ]

    if not matched_by_organizer:
        return _invalid_response()

    eligible_cards: list[EligibleGameCard] = []

    for game in matched_by_organizer:
        game_id = str(game["id"])
        title = str(game.get("title") or f"Игра {game_id}")
        created_at = to_almaty(game["created_at"]) if game.get("created_at") else now_almaty
        raw_fee = game.get("entry_fee") if game.get("entry_fee") is not None else game.get("price")
        price_dec = _to_decimal(raw_fee) or Decimal("0")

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
                price=_normalize_price_value(price_dec),
                organizer_name="",
                unpaid_players=unpaid,
            )
        )

    if not eligible_cards:
        return _invalid_response()

    return ReceiptEvaluationResponse(
        is_valid=True,
        summary_message=VALID_RECEIPT_MESSAGE,
        errors=[],
        eligible_games=eligible_cards,
    )