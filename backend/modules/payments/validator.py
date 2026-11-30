from __future__ import annotations

from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from backend.modules.payments.parser import is_recipient_match, to_almaty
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


def evaluate_receipt_against_games(
    receipt: ParsedReceipt,
    games: list[dict[str, Any]],
    used_numbers_by_game: dict[str, set[str]],
) -> ReceiptEvaluationResponse:
    """
    Evaluates a receipt against active games in the group:
    - Checks recipient match
    - Checks receipt number uniqueness in group
    - Checks receipt date is today (Almaty timezone)
    - WITHOUT checking sum/amount equality.
    """
    has_required_fields = (
        bool(receipt.receipt_number)
        and receipt.paid_at is not None
        and bool(receipt.recipient)
    )

    if not has_required_fields:
        return _invalid_response()

    # Check date is today (Almaty timezone)
    receipt_dt = to_almaty(receipt.paid_at)
    now_almaty = datetime.now(receipt_dt.tzinfo or to_almaty(datetime.now()))
    if receipt_dt.date() != now_almaty.date():
        return _invalid_response()

    active_games = [g for g in games if not _is_game_closed_or_finished(g)]
    matched_by_organizer = [
        g for g in active_games if is_recipient_match(receipt.recipient, g.get("organizer_name"))
    ]

    if not matched_by_organizer:
        return _invalid_response()

    eligible_cards: list[EligibleGameCard] = []

    for game in matched_by_organizer:
        game_id = str(game["id"])
        title = str(game.get("title") or f"Игра {game_id}")
        organizer_name = str(game.get("organizer_name") or "")
        created_at = to_almaty(game["created_at"])
        price_dec = _to_decimal(game.get("entry_fee") if game.get("entry_fee") is not None else game.get("price")) or Decimal("0")
        used_nums = used_numbers_by_game.get(game_id, set())

        # Check receipt number uniqueness in group (without checking sum)
        if receipt.receipt_number in used_nums:
            continue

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
                organizer_name=organizer_name,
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
