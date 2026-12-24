from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import TypeVar
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.scoreboard.client import ScoreboardApiClient, get_scoreboard_client
from backend.app.domains.scoreboard.config import (
    ScoreboardConfig,
    load_scoreboard_config,
    normalize_board_id,
)
from backend.app.domains.scoreboard.models import Scoreboard
from backend.app.domains.scoreboard.repository import ScoreboardRepository
from backend.app.domains.scoreboard.schemas import (
    BoardSettingsPayload,
    BoardTarget,
    ScoreUpdatePayload,
    SyncResult,
    TimerControlPayload,
    build_web_app_url,
)

logger = logging.getLogger(__name__)
PayloadT = TypeVar("PayloadT")

_background_tasks: set[asyncio.Task[object]] = set()


class ScoreboardService:
    def __init__(
        self,
        session: AsyncSession | None = None,
        client: ScoreboardApiClient | None = None,
        config: ScoreboardConfig | None = None,
    ) -> None:
        self._session = session
        self._client = client or get_scoreboard_client()
        self._config = config or load_scoreboard_config()

    async def resolve_target(
        self,
        *,
        game_id: UUID | None = None,
        community_id: UUID | None = None,
        explicit_board_id: str | None = None,
    ) -> BoardTarget:
        fallback = self._config.default_board_id
        if explicit_board_id:
            return BoardTarget(
                board_id=normalize_board_id(explicit_board_id, fallback=fallback),
                community_id=community_id,
                game_id=game_id,
                source="explicit",
            )

        if self._session is None:
            return BoardTarget(
                board_id=fallback,
                community_id=community_id,
                game_id=game_id,
                source="fallback",
            )

        repo = ScoreboardRepository(self._session)
        board: Scoreboard | None = None
        source = "fallback"

        if game_id is not None:
            board = await repo.get_for_game(game_id)
            if board is not None:
                source = "db_game"

        if board is None and community_id is not None:
            board = await repo.get_for_community(community_id)
            if board is not None:
                source = "db_community"

        if board is None:
            return BoardTarget(
                board_id=fallback,
                community_id=community_id,
                game_id=game_id,
                source="fallback",
            )

        board_id = normalize_board_id(board.name, fallback=fallback)
        return BoardTarget(
            board_id=board_id,
            scoreboard_id=board.id,
            community_id=board.community_id or community_id,
            game_id=board.active_game_id or game_id,
            source=source,
        )

    async def _is_enabled_for_context(
        self,
        *,
        game_id: UUID | None = None,
        community_id: UUID | None = None,
    ) -> bool:
        if not self._config.enabled:
            return False
        if self._config.ignore_preset_flag or self._session is None:
            return True
        repo = ScoreboardRepository(self._session)
        preset_flag = await repo.get_preset_use_scoreboard(
            game_id=game_id,
            community_id=community_id,
        )
        return True if preset_flag is None else preset_flag

    async def _touch_if_needed(self, target: BoardTarget) -> None:
        if (
            not self._config.sync_board_telemetry
            or self._session is None
            or target.scoreboard_id is None
        ):
            return
        try:
            repo = ScoreboardRepository(self._session)
            await repo.touch_sync(target.scoreboard_id, bump_version=True)
            await self._session.commit()
        except Exception as exc:
            logger.warning(
                "Scoreboard telemetry touch failed (board=%s, scoreboard_id=%s): %s",
                target.board_id,
                target.scoreboard_id,
                exc,
            )
            try:
                await self._session.rollback()
            except Exception:
                pass

    async def _run_sync(
        self,
        operation_name: str,
        payload: PayloadT,
        sender: Callable[[str, PayloadT], Awaitable[dict[str, object]]],
        *,
        game_id: UUID | None = None,
        community_id: UUID | None = None,
        explicit_board_id: str | None = None,
    ) -> SyncResult:
        target = await self.resolve_target(
            game_id=game_id,
            community_id=community_id,
            explicit_board_id=explicit_board_id,
        )
        if not await self._is_enabled_for_context(game_id=game_id, community_id=community_id):
            logger.debug(
                "Scoreboard %s skipped (board=%s, game_id=%s, reason=disabled)",
                operation_name,
                target.board_id,
                game_id,
            )
            return SyncResult.skipped(target.board_id, "disabled")

        try:
            data = await sender(target.board_id, payload)
            await self._touch_if_needed(target)
            return SyncResult.from_api_response(target.board_id, data)
        except Exception as exc:
            logger.warning(
                "Scoreboard %s failed (board=%s, game_id=%s): %s",
                operation_name,
                target.board_id,
                game_id,
                exc,
            )
            return SyncResult.failure(target.board_id, str(exc))

    async def sync_score(
        self,
        payload: ScoreUpdatePayload,
        *,
        game_id: UUID | None = None,
        community_id: UUID | None = None,
        explicit_board_id: str | None = None,
    ) -> SyncResult:
        return await self._run_sync(
            "sync_score",
            payload,
            self._client.set_score,
            game_id=game_id,
            community_id=community_id,
            explicit_board_id=explicit_board_id,
        )

    async def sync_timer(
        self,
        payload: TimerControlPayload,
        *,
        game_id: UUID | None = None,
        community_id: UUID | None = None,
        explicit_board_id: str | None = None,
    ) -> SyncResult:
        return await self._run_sync(
            "sync_timer",
            payload,
            self._client.control_timer,
            game_id=game_id,
            community_id=community_id,
            explicit_board_id=explicit_board_id,
        )

    async def sync_settings(
        self,
        payload: BoardSettingsPayload,
        *,
        game_id: UUID | None = None,
        community_id: UUID | None = None,
        explicit_board_id: str | None = None,
    ) -> SyncResult:
        return await self._run_sync(
            "sync_settings",
            payload,
            self._client.update_settings,
            game_id=game_id,
            community_id=community_id,
            explicit_board_id=explicit_board_id,
        )

    def web_app_url(self, board_id: str | None = None) -> str:
        return build_web_app_url(
            self._config.web_app_url,
            board_id,
            fallback=self._config.default_board_id,
        )


def _log_task_exception(task: asyncio.Task[object]) -> None:
    _background_tasks.discard(task)
    if task.cancelled():
        return
    exc = task.exception()
    if exc is not None:
        logger.warning("Background scoreboard sync task crashed: %s", exc)


def schedule_score_sync(
    payload: ScoreUpdatePayload,
    *,
    game_id: UUID | None = None,
    community_id: UUID | None = None,
    explicit_board_id: str | None = None,
) -> None:
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        logger.debug("Skipping background scoreboard sync: no running event loop")
        return

    service = ScoreboardService(session=None)
    task = loop.create_task(
        service.sync_score(
            payload,
            game_id=game_id,
            community_id=community_id,
            explicit_board_id=explicit_board_id,
        )
    )
    _background_tasks.add(task)
    task.add_done_callback(_log_task_exception)
