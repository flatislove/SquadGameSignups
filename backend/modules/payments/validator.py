from __future__ import annotations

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

CURRENCY_SYMBOL = "₸"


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


def _format_price_label(price_dec: Decimal) -> str:
    return str(_normalize_price_value(price_dec))


def evaluate_receipt_against_games(
    receipt: ParsedReceipt,
    games: list[dict[str, Any]],
    used_numbers_by_game: dict[str, set[str]],
) -> ReceiptEvaluationResponse:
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

    receipt_amount_dec = _to_decimal(receipt.amount)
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
                    message=(
                        f"Получатель «{receipt.recipient}» не совпадает "
                        "с организатором активных игр"
                    ),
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
        created_at = to_almaty(game["created_at"])
        price_dec = _to_decimal(game.get("price"))

        game_failed = False

        if price_dec is None or receipt_amount_dec is None:
            game_failed = True
            game_specific_errors.append(
                ValidationIssue(
                    code=ValidationCode.GAME_PRICE_NOT_SET,
                    message=f"«{title}»: не задана стоимость игры",
                )
            )
        elif price_dec != receipt_amount_dec:
            game_failed = True
            game_specific_errors.append(
                ValidationIssue(
                    code=ValidationCode.AMOUNT_MISMATCH,
                    message=(
                        f"«{title}»: сумма чека ({receipt.amount} {CURRENCY_SYMBOL}) "
                        f"не совпадает со стоимостью игры "
                        f"({_format_price_label(price_dec)} {CURRENCY_SYMBOL})"
                    ),
                )
            )

        used_nums = used_numbers_by_game.get(game_id, set())
        if receipt.receipt_number in used_nums:
            game_failed = True
            game_specific_errors.append(
                ValidationIssue(
                    code=ValidationCode.DUPLICATE_RECEIPT_NUMBER,
                    message=(
                        f"«{title}»: чек № {receipt.receipt_number} "
                        "уже использован для этой игры"
                    ),
                )
            )

        if not game_failed and price_dec is not None:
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

    unique_errors: list[ValidationIssue] = []
    seen_msgs: set[str] = set()
    for err in game_specific_errors:
        if err.message not in seen_msgs:
            seen_msgs.add(err.message)
            unique_errors.append(err)

    is_valid = len(eligible_cards) > 0
    return ReceiptEvaluationResponse(
        receipt=receipt,
        is_valid=is_valid,
        errors=unique_errors,
        eligible_games=eligible_cards,
    )