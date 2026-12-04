from __future__ import annotations

from typing import Any

from backend.core.auth import CurrentUser
from backend.core.permissions import resolve_access_context
from backend.modules.reports.schemas import PersonalReportResponse


class ReportsService:
    """Формирует персональный отчёт игрока по группе/чату."""

    async def get_personal_report(
        self,
        user: CurrentUser,
        chat_id: int | None = None,
    ) -> PersonalReportResponse:
        if chat_id is not None:
            await resolve_access_context(user, chat_id)

        # Базовая безопасная заглушка: при необходимости подключи сюда
        # выборку посещений и матчей из games / matches / players repo
        stats: dict[str, Any] = {
            "visits_count": 0,
            "win_rate": None,
            "last_visit_date": None,
        }

        return PersonalReportResponse(
            chat_id=chat_id,
            user_id=user.id,
            visits_count=int(stats.get("visits_count") or 0),
            win_rate=stats.get("win_rate"),
            last_visit_date=stats.get("last_visit_date"),
        )