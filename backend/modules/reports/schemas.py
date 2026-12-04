from __future__ import annotations

from pydantic import BaseModel


class PersonalReportResponse(BaseModel):
    chat_id: int | None = None
    user_id: int
    visits_count: int = 0
    win_rate: float | None = None
    last_visit_date: str | None = None