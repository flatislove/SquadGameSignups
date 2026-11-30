from __future__ import annotations

from fastapi import APIRouter

from backend.modules.lineup_balance.api import router as lineup_balance_router

router = APIRouter()
router.include_router(lineup_balance_router)