from __future__ import annotations

import html
import json
import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.core.errors import AppError, NotFoundError
from backend.app.db.session import get_db_session
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.reports.repository import ReportsRepository
from backend.app.domains.reports.schemas import GameReportDetailsOut, ReportsOverviewOut
from backend.app.domains.reports.service import ReportsService

router = APIRouter(
    prefix="/communities/{community_id}/reports",
    tags=["reports"],
)


def _parse_uuid(value: str, field_name: str) -> uuid.UUID:
    try:
        return uuid.UUID(value.strip())
    except (ValueError, AttributeError) as exc:
        raise AppError(
            "INVALID_UUID",
            f"Некорректный {field_name}",
            status_code=422,
        ) from exc


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


def _build_reports_service(session: AsyncSession, bot: Any | None = None) -> ReportsService:
    return ReportsService(ReportsRepository(session), bot=bot)


def _escape_tg_html(value: Any) -> str:
    return html.escape(str(value or ""), quote=False)


def _format_report_message(report: GameReportDetailsOut) -> str:
    lines = [
        f"<b>Статистика: {_escape_tg_html(report.game_title)}</b>",
        f"Дата: {_escape_tg_html(report.game_date)}",
    ]
    if report.standings:
        lines.append("")
        lines.append("<b>Команды</b>")
        lines.extend(
            f"{row.rank}. {_escape_tg_html(row.team_name)} — {row.wins}П/{row.losses}П, {row.points_for}:{row.points_against}"
            for row in report.standings
        )
    if report.player_rows:
        lines.append("")
        lines.append("<b>Игроки</b>")
        lines.extend(
            f"{_escape_tg_html(row.player_name)} — {row.points:+g} оч. ({row.total_actions} действий)"
            for row in report.player_rows[:20]
        )
    return "\n".join(lines)


@router.get("", response_model=ReportsOverviewOut)
async def get_community_reports(
    community_id: str,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> ReportsOverviewOut:
    valid_community_id = _parse_uuid(community_id, "community_id")
    bot = _get_bot(request)
    await CommunitiesService(session, bot=bot).ensure_member(valid_community_id, tg_user_id)

    service = _build_reports_service(session, bot=bot)
    user_player_id = await service.resolve_community_player_id(
        community_id=str(valid_community_id),
        tg_user_id=tg_user_id,
    )
    return await service.build_overview(
        community_id=str(valid_community_id),
        user_player_id=user_player_id,
    )


@router.get("/games/{game_id}", response_model=GameReportDetailsOut)
async def get_game_report_details(
    community_id: str,
    game_id: str,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> GameReportDetailsOut:
    valid_community_id = _parse_uuid(community_id, "community_id")
    valid_game_id = _parse_uuid(game_id, "game_id")
    bot = _get_bot(request)
    await CommunitiesService(session, bot=bot).ensure_member(valid_community_id, tg_user_id)

    service = _build_reports_service(session, bot=bot)
    game = await service.get_game(
        community_id=str(valid_community_id),
        game_id=str(valid_game_id),
    )
    if not game:
        raise NotFoundError("Игра не найдена")

    return await service.build_game_details(
        community_id=str(valid_community_id),
        game_id=str(valid_game_id),
        game=game,
    )


@router.post("/games/{game_id}/publish", response_model=dict[str, bool])
async def publish_game_report(
    community_id: str,
    game_id: str,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, bool]:
    valid_community_id = _parse_uuid(community_id, "community_id")
    valid_game_id = _parse_uuid(game_id, "game_id")
    bot = _get_bot(request)
    communities = CommunitiesService(session, bot=bot)
    await communities.ensure_manager(valid_community_id, tg_user_id)

    service = _build_reports_service(session, bot=bot)
    game = await service.get_game(str(valid_community_id), str(valid_game_id))
    if not game:
        raise NotFoundError("Игра не найдена")

    community = await communities.get_community_or_404(valid_community_id)
    if community.chat_id is None:
        raise AppError(
            "COMMUNITY_CHAT_MISSING",
            "У сообщества не привязан Telegram-чат для публикации отчёта",
            status_code=422,
        )

    report = await service.build_game_details(
        str(valid_community_id),
        str(valid_game_id),
        game,
    )
    key = f"report.publish:{valid_game_id}"
    payload_json = json.dumps(
        {
            "chat_id": int(community.chat_id),
            "message": _format_report_message(report),
        },
        ensure_ascii=False,
    )
    await session.execute(
        text("""
            INSERT INTO public.outbox_events (
                event_type,
                aggregate_type,
                aggregate_id,
                payload,
                idempotency_key,
                status,
                next_retry_at
            )
            VALUES (
                'report.publish',
                'game',
                CAST(:game_id AS uuid),
                CAST(:payload AS jsonb),
                :key,
                'pending',
                timezone('utc'::text, now())
            )
            ON CONFLICT (idempotency_key) DO UPDATE
            SET
                payload = EXCLUDED.payload,
                status = 'pending',
                next_retry_at = timezone('utc'::text, now())
            WHERE public.outbox_events.status <> 'sent'
        """),
        {
            "game_id": str(valid_game_id),
            "payload": payload_json,
            "key": key,
        },
    )
    return {"queued": True}
