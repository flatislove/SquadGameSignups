from __future__ import annotations

from fastapi import APIRouter

from backend.modules.signups.admin_routes import router as admin_router
from backend.modules.signups.user_routes import (
    VALID_PAYMENT_STATUSES,
    _ensure_game_open_for_signup,
    _extract_entry_fee,
    _parse_non_negative_float,
    _resolve_venue_name,
    _to_int_or_none,
    _try_charge_deposit_for_signup,
    cancel_signup,
    get_my_games,
    get_signup_status,
    router as user_router,
    signup_user,
)

LOCKED_GAME_STATUSES = ("closed", "cancelled")

router = APIRouter()
router.include_router(user_router)
router.include_router(admin_router)

__all__ = [
    "LOCKED_GAME_STATUSES",
    "VALID_PAYMENT_STATUSES",
    "_ensure_game_open_for_signup",
    "_extract_entry_fee",
    "_parse_non_negative_float",
    "_resolve_venue_name",
    "_to_int_or_none",
    "_try_charge_deposit_for_signup",
    "cancel_signup",
    "get_my_games",
    "get_signup_status",
    "router",
    "signup_user",
]