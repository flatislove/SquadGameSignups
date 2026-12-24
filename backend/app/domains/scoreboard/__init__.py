from __future__ import annotations

from backend.app.domains.scoreboard.client import (
    ScoreboardApiClient,
    ScoreboardApiError,
    close_client,
    get_scoreboard_client,
)
from backend.app.domains.scoreboard.config import (
    BOARD_ID_RE,
    DEFAULT_API_BASE_URL,
    DEFAULT_SCORE_COLORS,
    DEFAULT_WEB_APP_URL,
    MAX_BRIGHTNESS,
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
from backend.app.domains.scoreboard.service import ScoreboardService, schedule_score_sync

__all__ = [
    "BOARD_ID_RE",
    "BoardSettingsPayload",
    "BoardTarget",
    "DEFAULT_API_BASE_URL",
    "DEFAULT_SCORE_COLORS",
    "DEFAULT_WEB_APP_URL",
    "MAX_BRIGHTNESS",
    "Scoreboard",
    "ScoreboardApiClient",
    "ScoreboardApiError",
    "ScoreboardConfig",
    "ScoreboardRepository",
    "ScoreboardService",
    "ScoreUpdatePayload",
    "SyncResult",
    "TimerControlPayload",
    "build_web_app_url",
    "close_client",
    "get_scoreboard_client",
    "load_scoreboard_config",
    "normalize_board_id",
    "schedule_score_sync",
]
