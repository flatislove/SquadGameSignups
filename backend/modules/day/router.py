from __future__ import annotations

from fastapi import APIRouter

from backend.modules.day.lifecycle_service import (
    ClosedDayFinishEditSchema,
    close_game_day,
    unlock_closed_day_edit,
    finish_closed_day_edit,
)
from backend.modules.day.report_service import (
    get_live_day_report as report_get_live_day_report,
    open_live_report_page,
    get_day_report_png,
)

combined_router = APIRouter()

combined_router.post("/api/games/{game_id}/close")(close_game_day)
combined_router.post("/api/games/{game_id}/unlock-closed-edit")(unlock_closed_day_edit)
combined_router.post("/api/games/{game_id}/finish-closed-edit")(finish_closed_day_edit)

combined_router.get("/api/games/{game_id}/live-report")(report_get_live_day_report)
combined_router.get("/live/{game_id}")(open_live_report_page)
combined_router.get("/api/games/{game_id}/report.png")(get_day_report_png)

router = combined_router
