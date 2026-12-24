from __future__ import annotations

import os
import re
from dataclasses import dataclass

BOARD_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
MAX_BRIGHTNESS = 255
DEFAULT_API_BASE_URL = "https://scoreboard-khn8.onrender.com"
DEFAULT_WEB_APP_URL = "https://splusscoreboard.github.io/Scoreboard/"

DEFAULT_SCORE_COLORS: dict[str, str] = {
    "default": "#00ff78",
    "left": "#ff9500",
    "right": "#ff0000",
}


def _parse_bool_env(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _parse_float_env(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = float(raw.strip())
    except ValueError:
        return default
    return value if value > 0 else default


def _get_settings_api_base_url() -> str:
    try:
        from backend.app.core.config import get_settings

        return (get_settings().scoreboard_api_base_url or "").strip().rstrip("/")
    except Exception:
        return ""


@dataclass(frozen=True)
class ScoreboardConfig:
    enabled: bool
    api_base_url: str
    default_board_id: str
    web_app_url: str
    timeout_sec: float
    health_timeout_sec: float
    sync_board_telemetry: bool
    ignore_preset_flag: bool


def normalize_board_id(board_id: str | None, fallback: str = "main") -> str:
    safe_fallback = fallback.strip() if BOARD_ID_RE.fullmatch(fallback.strip()) else "main"
    if board_id is None:
        return safe_fallback
    candidate = board_id.strip()
    if BOARD_ID_RE.fullmatch(candidate):
        return candidate
    return safe_fallback


def load_scoreboard_config() -> ScoreboardConfig:
    enabled = _parse_bool_env("SCOREBOARD_ENABLED", True)

    raw_base_url = (
        _get_settings_api_base_url()
        or os.getenv("SCOREBOARD_API_BASE_URL")
        or os.getenv("API_BASE_URL")
        or DEFAULT_API_BASE_URL
    ).strip().rstrip("/")
    api_base_url = raw_base_url or DEFAULT_API_BASE_URL

    raw_board_id = (
        os.getenv("SCOREBOARD_BOARD_ID")
        or os.getenv("BOARD_ID")
        or "main"
    ).strip()
    default_board_id = normalize_board_id(raw_board_id, fallback="main")

    web_app_url = (
        os.getenv("SCOREBOARD_WEB_APP_URL")
        or os.getenv("WEB_APP_URL")
        or DEFAULT_WEB_APP_URL
    ).strip() or DEFAULT_WEB_APP_URL

    timeout_sec = _parse_float_env("SCOREBOARD_TIMEOUT_SEC", 25.0)
    health_timeout_sec = _parse_float_env("SCOREBOARD_HEALTH_TIMEOUT_SEC", 35.0)
    sync_board_telemetry = _parse_bool_env("SCOREBOARD_SYNC_TELEMETRY", False)
    ignore_preset_flag = _parse_bool_env("SCOREBOARD_IGNORE_PRESET", False)

    return ScoreboardConfig(
        enabled=enabled,
        api_base_url=api_base_url,
        default_board_id=default_board_id,
        web_app_url=web_app_url,
        timeout_sec=timeout_sec,
        health_timeout_sec=health_timeout_sec,
        sync_board_telemetry=sync_board_telemetry,
        ignore_preset_flag=ignore_preset_flag,
    )
